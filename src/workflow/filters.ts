/**
 * Reading the path filters that decide whether a workflow runs.
 *
 * Two shapes are in use and both matter:
 *
 *  - **Trigger filters** — `on.pull_request.paths`, which stop the workflow
 *    being scheduled at all.
 *  - **`dorny/paths-filter`** — a step that computes what changed and sets
 *    outputs that later jobs gate on with `if:`. This is the pattern most guides
 *    recommend, so a tool that only reads trigger filters misses the majority of
 *    real monorepo setups.
 *
 * Both are collected, because the gap is identical in each: a filter listing a
 * consumer's directory and not its dependencies' directories.
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { asArray, asMap, asString, asStringArray, isMap, parseYaml } from '../yaml/parse.ts';
import type { PathFilter, Workflow } from '../types.ts';

const WORKFLOW_EXTENSIONS = new Set(['.yml', '.yaml']);

/** Triggers whose `paths` decide whether the workflow runs for a change. */
const FILTERABLE_EVENTS = new Set(['push', 'pull_request', 'pull_request_target', 'merge_group']);

export async function readWorkflows(root: string): Promise<Workflow[]> {
  const directory = path.join(root, '.github', 'workflows');

  let entries: string[];
  try {
    entries = (await readdir(directory)).sort();
  } catch {
    return [];
  }

  const workflows: Workflow[] = [];

  for (const entry of entries) {
    if (!WORKFLOW_EXTENSIONS.has(path.extname(entry).toLowerCase())) continue;

    const absolute = path.join(directory, entry);
    const info = await stat(absolute).catch(() => undefined);
    if (info === undefined || !info.isFile()) continue;

    const source = await readFile(absolute, 'utf8').catch(() => undefined);
    if (source === undefined) continue;

    workflows.push(parseWorkflow(source, `.github/workflows/${entry}`));
  }

  return workflows;
}

export function parseWorkflow(source: string, filePath: string): Workflow {
  const document = parseYaml(source);
  const root = asMap(document.value);

  const errors = document.errors.map((error) => ({ line: error.line, message: error.message }));

  // A workflow that will not parse completely is reported rather than analysed
  // in part: a job hidden behind an unsupported construct would otherwise look
  // like a workflow with no filters, which is the "safe" answer and the wrong
  // one.
  if (root === null || errors.length > 0) {
    return { path: filePath, name: null, filters: [], runsOnEverything: false, errors };
  }

  const lineOf = (dotted: string, fallback = 1): number => document.lines.get(dotted) ?? fallback;
  const filters: PathFilter[] = [];

  // --- trigger filters -----------------------------------------------------
  const on = root['on'] ?? root[true as unknown as string];
  const triggers = asMap(on);
  let hasFilterableTrigger = false;
  let anyTriggerFiltered = false;

  if (triggers !== null) {
    for (const [event, config] of Object.entries(triggers)) {
      if (!FILTERABLE_EVENTS.has(event)) continue;
      hasFilterableTrigger = true;

      const detail = asMap(config);
      if (detail === null) continue;

      const include = asStringArray(detail['paths']);
      const ignore = asStringArray(detail['paths-ignore']);
      if (include.length === 0 && ignore.length === 0) continue;

      anyTriggerFiltered = true;
      filters.push({
        origin: 'trigger',
        include,
        ignore,
        line: lineOf(`on.${event}`, 1),
      });
    }
  } else if (asString(on) !== null || Array.isArray(on)) {
    // `on: push` or `on: [push, pull_request]` — no filters possible.
    hasFilterableTrigger = true;
  }

  // --- dorny/paths-filter steps -------------------------------------------
  const jobs = asMap(root['jobs']);
  if (jobs !== null) {
    for (const [jobId, value] of Object.entries(jobs)) {
      const job = asMap(value);
      if (job === null) continue;

      for (const [index, entry] of asArray(job['steps']).entries()) {
        if (!isMap(entry)) continue;

        const uses = asString(entry['uses']);
        if (uses === null || !/^dorny\/paths-filter(@|$)/i.test(uses)) continue;

        const stepPath = `jobs.${jobId}.steps[${index}]`;
        filters.push(...readPathsFilterAction(entry, lineOf(stepPath, 1)));
      }
    }
  }

  return {
    path: filePath,
    name: asString(root['name']),
    filters,
    runsOnEverything: hasFilterableTrigger && !anyTriggerFiltered && filters.length === 0,
    errors,
  };
}

/**
 * Read the `filters` input of a `dorny/paths-filter` step.
 *
 * The input is a YAML document embedded in a string, which is why the parser is
 * re-entered here. Each key becomes its own filter, since each is gated on
 * independently by a later `if:`.
 */
export function readPathsFilterAction(step: Record<string, unknown>, line: number): PathFilter[] {
  const withBlock = asMap(step['with'] as never);
  if (withBlock === null) return [];

  const raw = asString(withBlock['filters']);
  if (raw === null) return [];

  const inner = parseYaml(raw);
  const map = asMap(inner.value);
  if (map === null) return [];

  const filters: PathFilter[] = [];

  for (const [key, value] of Object.entries(map)) {
    const globs = asStringArray(value);
    // A single-string filter is legal: `api: 'packages/api/**'`.
    const single = asString(value);
    const include = globs.length > 0 ? globs : single !== null ? [single] : [];
    if (include.length === 0) continue;

    // A leading `!` negates, matching the action's own semantics.
    filters.push({
      origin: 'paths-filter-action',
      include: include.filter((glob) => !glob.startsWith('!')),
      ignore: include.filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1)),
      key,
      line,
    });
  }

  return filters;
}
