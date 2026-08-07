/**
 * The library surface.
 *
 * Everything the CLI does is reachable from here, so a repository that wants to
 * generate its path filters from the graph — rather than check them against it
 * — has the graph and the coverage available directly.
 */

export { analyze, filterCovers, suggestPaths, VERSION, type AnalyzeOptions } from './analyze.ts';

export { discoverWorkspace, transitiveDeps, type DiscoveryResult } from './workspace/discover.ts';
export { parseWorkflow, readPathsFilterAction, readWorkflows } from './workflow/filters.ts';

export { globToRegExp, matchesGlob, matchesRegex, firstMatch } from './scan/glob.ts';
export { parseJsonc, stripJsonComments, isRecord } from './jsonc.ts';
export { parseYaml, type YamlDocument, type YamlValue } from './yaml/parse.ts';

export { renderJson, type JsonOptions } from './report/json.ts';
export { renderTerminal, type TerminalOptions } from './report/terminal.ts';

export type {
  Coverage,
  Finding,
  FilterOrigin,
  Gap,
  PathFilter,
  Report,
  Severity,
  Summary,
  Workflow,
  WorkspacePackage,
} from './types.ts';

export { SEVERITIES, compareSeverity, isAtLeast } from './types.ts';
