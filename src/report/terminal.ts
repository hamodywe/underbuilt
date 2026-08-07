/**
 * The report.
 *
 * The gap is the product, so it leads: each finding names a filter, the package
 * it guards, and the dependencies it will not notice — with the route through
 * the graph, because `api → utils → logger` explains itself and "logger is
 * missing" does not.
 */

import { createStyler, padEnd, padStart, truncate, type StyleName, type Styler } from './style.ts';
import { suggestPaths } from '../analyze.ts';
import type { Finding, Report, Severity } from '../types.ts';

export interface TerminalOptions {
  /** List every package with its dependencies and coverage. */
  readonly verbose?: boolean;
}

const SEVERITY_COLOUR: Readonly<Record<Severity, StyleName>> = {
  error: 'red',
  warning: 'yellow',
  info: 'grey',
};

export function renderTerminal(
  report: Report,
  stream: NodeJS.WriteStream,
  options: TerminalOptions = {},
): string {
  const style = createStyler(stream);
  const lines: string[] = [];

  lines.push(
    `${style('bold', report.tool.name)} ${style('dim', report.tool.version)} ${style('dim', '·')} ${report.root}`,
  );
  lines.push('');

  for (const warning of report.warnings) lines.push(`${style('yellow', 'note')} ${warning}`);
  if (report.warnings.length > 0) lines.push('');

  const { summary } = report;

  if (summary.packages === 0) {
    lines.push(style('grey', 'No workspace packages found. This tool is for monorepos.'));
    lines.push('');
    return lines.join('\n');
  }

  lines.push(...renderHeadline(report, style));
  lines.push('');

  for (const finding of report.findings) lines.push(...renderFinding(finding, report, style));

  if (report.findings.length === 0) {
    lines.push(
      style(
        'green',
        summary.filtered === 0
          ? 'No workflow filters by path, so every change runs everything. Nothing can be under-built.'
          : 'Every filtered workflow also runs for changes to the packages it depends on.',
      ),
    );
    lines.push('');
  }

  if (options.verbose) lines.push(...renderPackages(report, style));

  return lines.join('\n');
}

function renderHeadline(report: Report, style: Styler): string[] {
  const { summary } = report;
  const lines: string[] = [];

  lines.push(
    `${style('bold', String(summary.packages))} package${summary.packages === 1 ? '' : 's'} ` +
      `${style('dim', '·')} ${summary.filtered} of ${summary.workflows} workflow${summary.workflows === 1 ? '' : 's'} filter by path` +
      (summary.gaps > 0
        ? ` ${style('dim', '·')} ${style('red', `${summary.gaps} gap${summary.gaps === 1 ? '' : 's'}`)}`
        : ''),
  );

  if (report.workspaceSource !== null) {
    lines.push(`  ${style('dim', `workspace declared in ${report.workspaceSource}`)}`);
  }
  if (summary.unanalysable > 0) {
    lines.push(
      `  ${style('magenta', `${summary.unanalysable} workflow(s) could not be parsed and were not analysed`)}`,
    );
  }

  return lines;
}

function renderFinding(finding: Finding, report: Report, style: Styler): string[] {
  const lines: string[] = [];

  lines.push(
    `${style(SEVERITY_COLOUR[finding.severity], padEnd(finding.severity, 7))} ` +
      `${style('cyan', finding.ruleId)} ${style('grey', `${finding.location}:${finding.line}`)}`,
  );
  lines.push(`  ${finding.message}`);
  lines.push(`  ${style('dim', 'so:')} ${finding.consequence}`);
  lines.push(`  ${style('dim', 'fix:')} ${finding.remediation}`);

  for (const evidence of finding.evidence.slice(0, 6)) {
    lines.push(`    ${style('grey', truncate(evidence, 100))}`);
  }

  // For the flagship rule, print the exact block to paste. Most of the work in
  // fixing this is working out which paths to add.
  if (finding.ruleId === 'dependency-not-in-filter') {
    const paths = suggestPaths(report.gaps, finding.location);
    if (paths.length > 0) {
      lines.push('');
      lines.push(`    ${style('dim', 'add to this filter:')}`);
      for (const entry of paths.slice(0, 8)) lines.push(`      ${style('green', `- '${entry}'`)}`);
      if (paths.length > 8) lines.push(`      ${style('dim', `… and ${paths.length - 8} more`)}`);
    }
  }

  lines.push('');
  return lines;
}

function renderPackages(report: Report, style: Styler): string[] {
  const lines = [style('bold', 'Packages'), ''];

  const guarded = new Set(report.coverage.flatMap((entry) => entry.guards));
  const width = Math.min(34, Math.max(8, ...report.packages.map((pkg) => pkg.name.length)));

  for (const pkg of report.packages) {
    const mark = guarded.has(pkg.name) ? style('green', '✓') : style('yellow', '·');
    const deps =
      pkg.dependsOn.length === 0
        ? style('dim', 'no internal dependencies')
        : style('dim', `→ ${pkg.dependsOn.join(', ')}`);

    lines.push(
      `  ${mark} ${padEnd(truncate(pkg.name, width), width)} ${style('grey', padEnd(pkg.dir, 22))} ${deps}`,
    );
  }

  if (report.coverage.length > 0) {
    lines.push('', style('bold', 'What each filter guards'), '');
    for (const entry of report.coverage) {
      lines.push(
        `  ${padEnd(truncate(entry.workflow, 42), 42)} ${style('dim', entry.guards.join(', '))}`,
      );
    }
  }

  lines.push('');
  void padStart;
  return lines;
}
