/**
 * The machine-readable report.
 *
 * `schemaVersion` is the contract. Anything that would break a consumer reading
 * this — removing a field, changing a type, changing what a value means —
 * increments it and is listed in the CHANGELOG. Adding a field does not, so
 * consumers should ignore keys they do not recognise.
 *
 * `gaps` is the part worth acting on programmatically: each entry names a
 * workflow, the package it guards, the dependency it will not notice, and the
 * route between them.
 */

import type { Report } from '../types.ts';

export interface JsonOptions {
  readonly pretty?: boolean;
}

export function renderJson(report: Report, options: JsonOptions = {}): string {
  const payload = {
    schemaVersion: report.schemaVersion,
    tool: report.tool,
    workspaceSource: report.workspaceSource,
    summary: report.summary,
    warnings: report.warnings,
    packages: report.packages,
    workflows: report.workflows.map((workflow) => ({
      path: workflow.path,
      name: workflow.name,
      runsOnEverything: workflow.runsOnEverything,
      filters: workflow.filters,
      errors: workflow.errors,
    })),
    coverage: report.coverage,
    gaps: report.gaps,
    findings: report.findings,
  };

  return options.pretty === false ? JSON.stringify(payload) : `${JSON.stringify(payload, null, 2)}\n`;
}
