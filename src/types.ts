/**
 * The vocabulary.
 *
 * A path filter is a list of globs. A dependency graph is a list of edges.
 * Neither knows about the other, and that gap is the entire subject of this
 * tool.
 *
 *     paths: ['packages/api/**']       # the filter
 *     api → utils                      # the graph
 *
 * Change `utils`, and the filter does not fire. The API's tests do not run. The
 * pull request goes green, and the green means nothing — it is the result of a
 * test run that never happened.
 *
 * The industry name for this is **under-building**, and the usual answers are
 * to list every shared path in every consumer's filter by hand, or to adopt a
 * build system that computes the graph for you. Both work. Neither tells you
 * that you currently have the problem.
 */

export const SEVERITIES = ['error', 'warning', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

export function compareSeverity(a: Severity, b: Severity): number {
  return SEVERITIES.indexOf(a) - SEVERITIES.indexOf(b);
}

export function isAtLeast(severity: Severity, threshold: Severity): boolean {
  return compareSeverity(severity, threshold) <= 0;
}

/** A package in the workspace. */
export interface WorkspacePackage {
  readonly name: string;
  /** Directory relative to the repository root, POSIX-separated. */
  readonly dir: string;
  /** Names of other workspace packages it depends on directly. */
  readonly dependsOn: readonly string[];
  /** True when it is only depended on through devDependencies. */
  readonly devOnly: boolean;
}

/** Where a set of path globs came from. */
export type FilterOrigin =
  /** `on.pull_request.paths` or `on.push.paths`. */
  | 'trigger'
  /** A `dorny/paths-filter` step, which is the other common shape. */
  | 'paths-filter-action';

export interface PathFilter {
  readonly origin: FilterOrigin;
  /** Globs that make the workflow or job run. */
  readonly include: readonly string[];
  /** Globs that stop it running. */
  readonly ignore: readonly string[];
  /** For a `paths-filter` action, the filter key these globs belong to. */
  readonly key?: string;
  readonly line: number;
}

/** A workflow, and the filters that decide whether it runs. */
export interface Workflow {
  /** Path relative to the repository root, POSIX-separated. */
  readonly path: string;
  readonly name: string | null;
  readonly filters: readonly PathFilter[];
  /**
   * True when nothing restricts it by path, so every change runs it.
   *
   * These are never under-built, and saying so is useful: a repository whose
   * workflows all run on everything has no gap and no speed either.
   */
  readonly runsOnEverything: boolean;
  readonly errors: readonly { readonly line: number; readonly message: string }[];
}

/** A package a workflow's filters cover, and how. */
export interface Coverage {
  readonly workflow: string;
  /** Packages whose files match the filter, so a change to them runs it. */
  readonly guards: readonly string[];
}

/**
 * One package a workflow guards, and one dependency it will not notice.
 *
 * `via` is the shortest path through the graph, so a report can say
 * `api → utils → logger` rather than leaving somebody to work out why a change
 * three hops away should have run these tests.
 */
export interface Gap {
  readonly workflow: string;
  readonly guarded: string;
  readonly missing: string;
  readonly via: readonly string[];
  readonly missingDir: string;
  readonly line: number;
}

export interface Finding {
  readonly ruleId: string;
  readonly severity: Severity;
  readonly location: string;
  readonly line: number;
  readonly message: string;
  /** What it costs, concretely. */
  readonly consequence: string;
  readonly remediation: string;
  readonly evidence: readonly string[];
}

export interface Summary {
  readonly packages: number;
  readonly workflows: number;
  readonly filtered: number;
  readonly unanalysable: number;
  /** Guarded package / missing dependency pairs. */
  readonly gaps: number;
  /** Packages no filtered workflow guards at all. */
  readonly unguarded: number;
  readonly findings: number;
  readonly bySeverity: Readonly<Record<Severity, number>>;
}

export interface Report {
  readonly schemaVersion: 1;
  readonly tool: { readonly name: string; readonly version: string };
  readonly root: string;
  /** How the workspace was found — the field or file that declared it. */
  readonly workspaceSource: string | null;
  readonly packages: readonly WorkspacePackage[];
  readonly workflows: readonly Workflow[];
  readonly coverage: readonly Coverage[];
  readonly gaps: readonly Gap[];
  readonly findings: readonly Finding[];
  readonly summary: Summary;
  readonly warnings: readonly string[];
}
