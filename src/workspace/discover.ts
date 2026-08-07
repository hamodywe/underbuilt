/**
 * Finding the packages, and the edges between them.
 *
 * The graph is built from what each package declares about the others. That is
 * the honest source: a workspace dependency is written down in `package.json`,
 * and reading imports instead would mean parsing every source file to learn
 * something the manifest already states.
 *
 * A package is "internal" when its name matches another package in the
 * workspace. Version ranges are ignored — `workspace:*`, `^1.0.0` and `*` all
 * mean the same thing here, which is *this edge exists*.
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { isRecord, parseJsonc } from '../jsonc.ts';
import { matchesGlob } from '../scan/glob.ts';
import { asStringArray, asMap, parseYaml } from '../yaml/parse.ts';
import type { WorkspacePackage } from '../types.ts';

/** Depth limit when expanding a workspace glob such as `packages/*`. */
const MAX_GLOB_DEPTH = 4;

export interface DiscoveryResult {
  readonly packages: WorkspacePackage[];
  /** The field or file that declared the workspace. */
  readonly source: string | null;
  readonly warnings: string[];
}

export async function discoverWorkspace(root: string): Promise<DiscoveryResult> {
  const warnings: string[] = [];

  const rootManifest = await readManifest(path.join(root, 'package.json'));
  const patterns = await readWorkspacePatterns(root, rootManifest);

  if (patterns.globs.length === 0) {
    return {
      packages: [],
      source: null,
      warnings: ['no workspace declaration found — this does not look like a monorepo'],
    };
  }

  const directories = await expandPatterns(root, patterns.globs);
  const found: { name: string; dir: string; manifest: Record<string, unknown> }[] = [];

  for (const dir of directories) {
    const manifest = await readManifest(path.join(root, dir, 'package.json'));
    if (manifest === undefined) continue;

    const name = typeof manifest['name'] === 'string' ? manifest['name'] : undefined;
    if (name === undefined) {
      warnings.push(`${dir}/package.json has no name and was skipped`);
      continue;
    }
    found.push({ name, dir, manifest });
  }

  const names = new Set(found.map((entry) => entry.name));

  const packages: WorkspacePackage[] = found.map((entry) => {
    const runtime = internalDeps(entry.manifest, ['dependencies', 'peerDependencies'], names);
    const dev = internalDeps(entry.manifest, ['devDependencies'], names);
    const all = [...new Set([...runtime, ...dev])].sort();

    return {
      name: entry.name,
      dir: entry.dir,
      dependsOn: all,
      // Recorded per package rather than per edge: a package reachable only
      // through devDependencies still needs testing when its dependency
      // changes, so this is context rather than a reason to skip.
      devOnly: runtime.length === 0 && dev.length > 0,
    };
  });

  packages.sort((a, b) => a.name.localeCompare(b.name));
  return { packages, source: patterns.source, warnings };
}

interface Patterns {
  readonly globs: string[];
  readonly source: string | null;
}

/**
 * Read the workspace declaration.
 *
 * npm, Yarn and Bun put it in `package.json`; pnpm puts it in
 * `pnpm-workspace.yaml`. Both are checked, because a repository that migrated
 * between them frequently still carries the other.
 */
async function readWorkspacePatterns(
  root: string,
  manifest: Record<string, unknown> | undefined,
): Promise<Patterns> {
  const pnpmFile = path.join(root, 'pnpm-workspace.yaml');
  const pnpmText = await readFile(pnpmFile, 'utf8').catch(() => undefined);

  if (pnpmText !== undefined) {
    const document = parseYaml(pnpmText);
    const map = asMap(document.value);
    const globs = map === null ? [] : asStringArray(map['packages']);
    if (globs.length > 0) return { globs, source: 'pnpm-workspace.yaml' };
  }

  if (manifest !== undefined) {
    const field = manifest['workspaces'];

    // `workspaces` is either an array or `{ packages: [...] }` (Yarn 1).
    if (Array.isArray(field)) {
      const globs = field.filter((entry): entry is string => typeof entry === 'string');
      if (globs.length > 0) return { globs, source: 'package.json workspaces' };
    }
    if (isRecord(field) && Array.isArray(field['packages'])) {
      const globs = field['packages'].filter((entry): entry is string => typeof entry === 'string');
      if (globs.length > 0) return { globs, source: 'package.json workspaces.packages' };
    }
  }

  return { globs: [], source: null };
}

/**
 * Expand workspace globs into directories that contain a package.json.
 *
 * Only the directory structure is walked, and only to the depth the patterns
 * need, so a `packages/*` declaration never descends into `node_modules`.
 */
async function expandPatterns(root: string, globs: readonly string[]): Promise<string[]> {
  const negations = globs.filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1));
  const positives = globs.filter((glob) => !glob.startsWith('!'));

  const candidates = new Set<string>();

  const walk = async (relative: string, depth: number): Promise<void> => {
    if (depth > MAX_GLOB_DEPTH) return;

    let entries: string[];
    try {
      entries = (await readdir(path.join(root, relative))).sort();
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry === 'node_modules' || entry.startsWith('.')) continue;

      const child = relative === '' ? entry : `${relative}/${entry}`;
      const info = await stat(path.join(root, child)).catch(() => undefined);
      if (info === undefined || !info.isDirectory()) continue;

      // A directory matches if any positive pattern matches it, either
      // directly or with a trailing `/**` the author omitted.
      const matched = positives.some(
        (glob) => matchesGlob(child, normalise(glob)) || matchesGlob(child, `${normalise(glob)}/**`),
      );
      if (matched && !negations.some((glob) => matchesGlob(child, normalise(glob)))) {
        candidates.add(child);
      }

      await walk(child, depth + 1);
    }
  };

  await walk('', 0);

  const directories: string[] = [];
  for (const candidate of [...candidates].sort()) {
    const manifest = path.join(root, candidate, 'package.json');
    const info = await stat(manifest).catch(() => undefined);
    if (info?.isFile() === true) directories.push(candidate);
  }

  return directories;
}

function normalise(glob: string): string {
  return glob.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function internalDeps(
  manifest: Record<string, unknown>,
  fields: readonly string[],
  names: ReadonlySet<string>,
): string[] {
  const found = new Set<string>();

  for (const field of fields) {
    const block = manifest[field];
    if (!isRecord(block)) continue;
    for (const name of Object.keys(block)) {
      if (names.has(name)) found.add(name);
    }
  }

  return [...found];
}

async function readManifest(file: string): Promise<Record<string, unknown> | undefined> {
  const text = await readFile(file, 'utf8').catch(() => undefined);
  if (text === undefined) return undefined;
  const parsed = parseJsonc(text);
  return isRecord(parsed) ? parsed : undefined;
}

/**
 * Every package reachable from `name`, with the shortest path to each.
 *
 * Breadth-first, so the recorded route is the shortest one — which is what
 * makes a report say `api → utils → logger` instead of an arbitrary walk.
 * Cycles are common in monorepos and are simply not revisited.
 */
export function transitiveDeps(
  packages: readonly WorkspacePackage[],
  name: string,
): Map<string, string[]> {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const routes = new Map<string, string[]>();

  let frontier: { name: string; route: string[] }[] = [{ name, route: [name] }];
  const seen = new Set([name]);

  while (frontier.length > 0) {
    const next: { name: string; route: string[] }[] = [];

    for (const current of frontier) {
      for (const dependency of byName.get(current.name)?.dependsOn ?? []) {
        if (seen.has(dependency)) continue;
        seen.add(dependency);

        const route = [...current.route, dependency];
        routes.set(dependency, route);
        next.push({ name: dependency, route });
      }
    }

    frontier = next;
  }

  return routes;
}
