import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { analyze, filterCovers, suggestPaths } from '../src/analyze.ts';
import { discoverWorkspace, transitiveDeps } from '../src/workspace/discover.ts';
import { parseWorkflow } from '../src/workflow/filters.ts';
import type { PathFilter, WorkspacePackage } from '../src/types.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEAKY = path.join(REPO_ROOT, 'examples', 'leaky-filters');
const TIGHT = path.join(REPO_ROOT, 'examples', 'tight-filters');

interface Spec {
  readonly manifest?: Record<string, unknown>;
  readonly files?: Readonly<Record<string, string>>;
  readonly packages?: Readonly<Record<string, Record<string, unknown>>>;
}

async function withRepo<T>(spec: Spec, run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(tmpdir(), 'underbuilt-'));
  try {
    if (spec.manifest !== undefined) {
      await writeFile(path.join(root, 'package.json'), `${JSON.stringify(spec.manifest, null, 2)}\n`);
    }
    for (const [dir, manifest] of Object.entries(spec.packages ?? {})) {
      const target = path.join(root, dir, 'package.json');
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, `${JSON.stringify(manifest, null, 2)}\n`);
    }
    for (const [relative, contents] of Object.entries(spec.files ?? {})) {
      const target = path.join(root, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, contents);
    }
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function ruleIds(findings: readonly { ruleId: string }[]): string[] {
  return [...new Set(findings.map((finding) => finding.ruleId))].sort();
}

const pkg = (name: string, dir: string, dependsOn: string[] = []): WorkspacePackage => ({
  name,
  dir,
  dependsOn,
  devOnly: false,
});

describe('workspace discovery', () => {
  it('reads the workspaces field and builds the internal graph', async () => {
    await withRepo(
      {
        manifest: { name: 'root', private: true, workspaces: ['packages/*'] },
        packages: {
          'packages/a': { name: '@x/a', dependencies: { '@x/b': '*', lodash: '^4' } },
          'packages/b': { name: '@x/b' },
        },
      },
      async (root) => {
        const result = await discoverWorkspace(root);
        assert.equal(result.source, 'package.json workspaces');
        assert.equal(result.packages.length, 2);

        const a = result.packages.find((entry) => entry.name === '@x/a');
        // lodash is external and must not become an edge.
        assert.deepEqual(a?.dependsOn, ['@x/b']);
      },
    );
  });

  it('reads pnpm-workspace.yaml', async () => {
    await withRepo(
      {
        manifest: { name: 'root', private: true },
        files: { 'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n' },
        packages: { 'apps/a': { name: 'a' } },
      },
      async (root) => {
        const result = await discoverWorkspace(root);
        assert.equal(result.source, 'pnpm-workspace.yaml');
        assert.equal(result.packages.length, 1);
      },
    );
  });

  it('reads the Yarn 1 nested form', async () => {
    await withRepo(
      {
        manifest: { name: 'root', private: true, workspaces: { packages: ['packages/*'] } },
        packages: { 'packages/a': { name: 'a' } },
      },
      async (root) => {
        assert.equal((await discoverWorkspace(root)).packages.length, 1);
      },
    );
  });

  it('counts a devDependency as an edge', async () => {
    // A change to a package used only for building still needs the consumer
    // tested, so it is an edge like any other.
    await withRepo(
      {
        manifest: { name: 'root', private: true, workspaces: ['packages/*'] },
        packages: {
          'packages/a': { name: 'a', devDependencies: { b: '*' } },
          'packages/b': { name: 'b' },
        },
      },
      async (root) => {
        const result = await discoverWorkspace(root);
        assert.deepEqual(result.packages.find((entry) => entry.name === 'a')?.dependsOn, ['b']);
      },
    );
  });

  it('says so rather than throwing when there is no workspace', async () => {
    await withRepo({ manifest: { name: 'single', version: '1.0.0' } }, async (root) => {
      const result = await discoverWorkspace(root);
      assert.deepEqual(result.packages, []);
      assert.equal(result.source, null);
      assert.equal(result.warnings.length, 1);
    });
  });
});

describe('the dependency graph', () => {
  const packages = [
    pkg('a', 'packages/a', ['b']),
    pkg('b', 'packages/b', ['c']),
    pkg('c', 'packages/c'),
    pkg('lonely', 'packages/lonely'),
  ];

  it('walks transitively and records the shortest route', () => {
    const routes = transitiveDeps(packages, 'a');
    assert.deepEqual([...routes.keys()].sort(), ['b', 'c']);
    assert.deepEqual(routes.get('c'), ['a', 'b', 'c']);
  });

  it('returns nothing for a leaf', () => {
    assert.equal(transitiveDeps(packages, 'lonely').size, 0);
  });

  it('does not loop on a cycle', () => {
    const cyclic = [pkg('x', 'p/x', ['y']), pkg('y', 'p/y', ['x'])];
    const routes = transitiveDeps(cyclic, 'x');
    assert.deepEqual([...routes.keys()], ['y']);
  });
});

describe('reading path filters', () => {
  it('reads trigger paths', () => {
    const workflow = parseWorkflow(
      "name: CI\non:\n  pull_request:\n    paths:\n      - 'apps/api/**'\njobs:\n  t:\n    runs-on: x\n    steps: []\n",
      'ci.yml',
    );
    assert.equal(workflow.filters.length, 1);
    assert.deepEqual(workflow.filters[0]?.include, ['apps/api/**']);
    assert.equal(workflow.runsOnEverything, false);
  });

  it('recognises a workflow with no path restriction', () => {
    const workflow = parseWorkflow(
      'name: CI\non:\n  pull_request:\njobs:\n  t:\n    runs-on: x\n    steps: []\n',
      'ci.yml',
    );
    assert.deepEqual(workflow.filters, []);
    assert.equal(workflow.runsOnEverything, true);
  });

  it('reads a dorny/paths-filter step, which most guides recommend', () => {
    // A tool that only reads trigger paths misses the majority of real monorepo
    // setups.
    const workflow = parseWorkflow(
      [
        'name: CI',
        'on:',
        '  pull_request:',
        'jobs:',
        '  changes:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: dorny/paths-filter@v3',
        '        id: filter',
        '        with:',
        '          filters: |',
        '            web:',
        "              - 'apps/web/**'",
        '            api:',
        "              - 'apps/api/**'",
        '',
      ].join('\n'),
      'ci.yml',
    );

    assert.equal(workflow.filters.length, 2);
    assert.deepEqual(
      workflow.filters.map((filter) => filter.key).sort(),
      ['api', 'web'],
    );
    assert.ok(workflow.filters.every((filter) => filter.origin === 'paths-filter-action'));
  });

  it('reads a negated entry in a paths-filter as an ignore', () => {
    const workflow = parseWorkflow(
      [
        'name: CI',
        'on:',
        '  pull_request:',
        'jobs:',
        '  c:',
        '    runs-on: x',
        '    steps:',
        '      - uses: dorny/paths-filter@v3',
        '        with:',
        '          filters: |',
        '            api:',
        "              - 'apps/api/**'",
        "              - '!apps/api/docs/**'",
        '',
      ].join('\n'),
      'ci.yml',
    );

    assert.deepEqual(workflow.filters[0]?.include, ['apps/api/**']);
    assert.deepEqual(workflow.filters[0]?.ignore, ['apps/api/docs/**']);
  });

  it('reports a workflow it cannot parse rather than treating it as unfiltered', () => {
    // "No filters" is the safe-looking answer and the wrong one.
    const workflow = parseWorkflow('on:\n  pull_request:\njobs:\n  a: &anchor\n    runs-on: x\n', 'ci.yml');
    assert.ok(workflow.errors.length > 0);
    assert.equal(workflow.runsOnEverything, false);
  });
});

describe('filter coverage', () => {
  const filter = (include: string[], ignore: string[] = []): PathFilter => ({
    origin: 'trigger',
    include,
    ignore,
    line: 1,
  });

  it('covers a package whose directory is matched', () => {
    assert.equal(filterCovers(filter(['apps/api/**']), pkg('api', 'apps/api')), true);
  });

  it('does not cover a sibling', () => {
    assert.equal(filterCovers(filter(['apps/api/**']), pkg('web', 'apps/web')), false);
  });

  it('covers everything under a broad glob', () => {
    assert.equal(filterCovers(filter(['packages/**']), pkg('a', 'packages/a')), true);
  });

  it('lets an ignore glob beat a match', () => {
    // Exclusion is applied after the match, which is what makes a broad ignore
    // so quiet.
    const swallowed = filter(['packages/**'], ['packages/a/**']);
    assert.equal(filterCovers(swallowed, pkg('a', 'packages/a')), false);
    assert.equal(filterCovers(swallowed, pkg('b', 'packages/b')), true);
  });

  it('tolerates a leading ./ in a glob', () => {
    assert.equal(filterCovers(filter(['./apps/api/**']), pkg('api', 'apps/api')), true);
  });
});

describe('the leaky fixture', () => {
  it('finds the gap in both filter shapes', async () => {
    const report = await analyze({ root: LEAKY });
    const byWorkflow = new Set(report.gaps.map((gap) => gap.workflow));

    assert.ok([...byWorkflow].some((name) => name.includes('api.yml')), 'trigger paths');
    assert.ok([...byWorkflow].some((name) => name.includes('web.yml')), 'dorny/paths-filter');
    assert.equal(report.summary.gaps, 5);
  });

  it('follows the graph transitively and records the route', async () => {
    const report = await analyze({ root: LEAKY });
    const deep = report.gaps.find(
      (gap) => gap.guarded === '@shop/web' && gap.missing === '@shop/logger',
    );
    assert.deepEqual(deep?.via, ['@shop/web', '@shop/ui', '@shop/utils', '@shop/logger']);
  });

  it('suggests the exact paths to add', async () => {
    const report = await analyze({ root: LEAKY });
    const paths = suggestPaths(report.gaps, '.github/workflows/api.yml');
    assert.deepEqual(paths, ['packages/logger/**', 'packages/utils/**']);
  });

  it('reports packages no filter guards, separately', async () => {
    const report = await analyze({ root: LEAKY });
    assert.ok(ruleIds(report.findings).includes('package-not-guarded'));
  });

  it('groups gaps so one bad filter is one finding', async () => {
    const report = await analyze({ root: LEAKY });
    const grouped = report.findings.filter((finding) => finding.ruleId === 'dependency-not-in-filter');
    assert.equal(grouped.length, 2, 'one per filter, not one per missing package');
  });

  it('honours --ignore', async () => {
    const report = await analyze({ root: LEAKY, ignore: ['@shop/logger'] });
    assert.ok(report.gaps.every((gap) => gap.missing !== '@shop/logger'));
  });
});

describe('the tight fixture', () => {
  it('stays completely silent', async () => {
    // A rule that fires on the repository doing everything right fires
    // everywhere.
    const report = await analyze({ root: TIGHT });
    assert.deepEqual(report.findings, []);
    assert.equal(report.summary.gaps, 0);
  });

  it('counts the unfiltered workflow as covering everything', async () => {
    const report = await analyze({ root: TIGHT });
    assert.equal(report.summary.workflows, 2);
    assert.equal(report.summary.filtered, 1);
  });
});

describe('repositories this tool has nothing to say about', () => {
  it('reports no packages for a single-package repository', async () => {
    const report = await analyze({ root: REPO_ROOT });
    assert.deepEqual(report.packages, []);
    assert.deepEqual(report.findings, []);
  });

  it('produces the same report twice', async () => {
    assert.equal(
      JSON.stringify(await analyze({ root: LEAKY })),
      JSON.stringify(await analyze({ root: LEAKY })),
    );
  });
});
