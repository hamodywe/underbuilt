# underbuilt

**Your monorepo CI skipped the tests that would have caught it. The build is green.**

[![CI](https://github.com/hamodywe/underbuilt/actions/workflows/ci.yml/badge.svg)](https://github.com/hamodywe/underbuilt/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/underbuilt.svg)](https://www.npmjs.com/package/underbuilt)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

---

## The problem

```yaml
on:
  pull_request:
    paths:
      - 'apps/api/**'        # the filter
```

```
@shop/api  →  @shop/utils   # the dependency graph
```

Somebody changes a validation function in `@shop/utils`. The filter does not
fire. The API's tests do not run. The pull request goes green.

That green is not a passing test run. It is the **absence** of a test run,
rendered identically.

**Path filters cannot follow imports.** They match file paths; they know nothing
about your dependency graph. The industry name for the result is
*under-building*, and the usual advice is one of two things:

- list every shared path in every consumer's filter, by hand, forever — which
  drifts the first time somebody adds a dependency and forgets, or
- adopt a build system that computes the affected set for you.

Both work. **Neither tells you that you have the problem right now.**

## What it looks like

```console
$ npx underbuilt

6 packages · 2 of 2 workflows filter by path · 5 gaps
  workspace declared in package.json workspaces

error   dependency-not-in-filter .github/workflows/api.yml:6
  This filter runs for changes to `@shop/api`, but not for 2 packages it
  depends on: `@shop/logger`, `@shop/utils`.
  so: Change one of those packages and these tests do not run. The pull request
      goes green, and the green is the result of a test run that never happened
      — which is worse than a failing build, because a failing build tells you
      something.
    @shop/api → @shop/utils → @shop/logger  (packages/logger/)
    @shop/api → @shop/utils  (packages/utils/)

    add to this filter:
      - 'packages/logger/**'
      - 'packages/utils/**'
```

It prints the paths to paste. Working out *which* paths is most of the job.

## Install

```sh
npx underbuilt
```

Or as a dev dependency:

```sh
npm install --save-dev underbuilt
```

Requires Node 20.10 or newer. **Zero dependencies.**

## Use it

```sh
underbuilt                       # current repository
underbuilt ./some-monorepo
underbuilt --verbose             # every package, its edges, and what guards it
underbuilt --ignore @shop/docs   # leave a package out of the graph
underbuilt --json
```

In CI, on any pull request that touches a workflow or a manifest:

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npx underbuilt
```

Exit codes: `0` clean, `1` findings at or above the threshold, `2` bad usage.

## What it reads

| | |
| --- | --- |
| **Workspaces** | `package.json` `workspaces` (array or Yarn 1's `{ packages: […] }`), and `pnpm-workspace.yaml` |
| **Graph** | `dependencies`, `devDependencies` and `peerDependencies` that name another workspace package. Version ranges are ignored — `workspace:*` and `^1.0.0` both mean *this edge exists* |
| **Filters** | trigger `paths` / `paths-ignore`, **and** `dorny/paths-filter` steps |

That second filter shape matters. It is the pattern most monorepo guides
recommend — one `changes` job, then downstream jobs gated on its outputs — so a
tool that only reads trigger `paths` misses the majority of real setups. Both
are read, because the gap is identical in each.

## The rules

| Rule | Severity | Meaning |
| --- | --- | --- |
| `dependency-not-in-filter` | error | a filter guards a package but not something it depends on |
| `package-not-guarded` | warning | no path filter covers this package at all |
| `filter-matches-no-package` | info | every path in a filter misses — usually a package that moved |

Details and worked examples: [docs/rules.md](docs/rules.md).

## Try it

```sh
git clone https://github.com/hamodywe/underbuilt && cd underbuilt
npm install
node src/cli.ts examples/leaky-filters   # both filter shapes, five gaps
node src/cli.ts examples/tight-filters   # silence
```

The `leaky-filters` fixture is a six-package shop with a four-hop chain, one
workflow using trigger `paths` and one using `dorny/paths-filter`. Its README
spells out which change ships untested.

## Design notes

**Which package a filter guards is inferred from the filter, not from a name.**
If a filter matches files under `packages/api`, it guards `api`. No job-naming
convention is assumed, and nothing about your layout has to match anybody's
idea of a standard.

**The route is reported, not just the missing name.** `api → utils → logger`
explains itself. "logger is missing" leaves somebody to work out why a change
three hops away should have run these tests.

**Exclusion is applied after the match**, exactly as GitHub does it — so a broad
`paths-ignore` that swallows a dependency is caught, which is the quiet version
of this bug.

**A workflow that will not parse completely is not analysed at all.** A partial
read would report a workflow as having no filters, which is the safe-*looking*
answer and the wrong one.

**Zero dependencies, offline, deterministic.** No network, no build-system
adoption, nothing executed, nothing written. Two runs over the same repository
produce identical output.

## Limitations

- **It trusts the manifests.** An import that is not declared as a dependency —
  a phantom dependency, or a deep relative import across package boundaries —
  is not an edge here. `depcheck` and friends find those; this tool assumes the
  manifest is honest.
- **`if:` conditions on jobs are not modelled.** A job gated on something other
  than a paths-filter output may not run even when the filter fires.
- **`turbo.json` and `nx.json` are not read.** If you already use a build system
  that computes the affected set, your filters are probably not doing this job
  and this tool has little to say.
- **Reusable workflows are not followed.** A `uses:` pointing at another
  workflow is not opened, so filters declared there are invisible.
- **Globs are matched against representative paths** — `pkg/src/index.ts`,
  `pkg/package.json` and a couple more — rather than by comparing globs to
  globs. An exotic filter that matches only one unusual file inside a package
  may be judged as not covering it.
- **It does not know what your tests actually import.** A filter is judged
  against the declared graph, which is a superset of what a given test run
  touches. That errs toward reporting.

## FAQ

**We use Turborepo/Nx. Do we need this?**
Probably not. Those compute the affected set from the graph, which is the
correct fix. This tool is for the very large number of repositories using plain
path filters — and for checking that a migration to one of those is complete.

**Isn't the answer just to run everything on every change?**
It is a genuinely valid answer, and underbuilt reports nothing for a repository
that does it. Path filters exist to save CI minutes; this tool exists so you
know what they cost.

**Why is a devDependency an edge?**
Because a change to a package used only for building still needs its consumers
tested. The dev flag is recorded as context, not as a reason to skip.

**Does it modify anything?**
No. It only reads.

## Contributing

The most useful issue is a wrong verdict — a gap reported that is not real, or a
clean report on a repository that is under-building. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE) © hamodywe

## References

- [Monorepo CI in GitHub Actions: why path filters break when services share code](https://www.codewithkarani.com/blog/monorepo-github-actions-path-filters-shared-code) — the problem, named
- [`dorny/paths-filter`](https://github.com/dorny/paths-filter) — the second filter shape
- [Workflow syntax: `on.<push|pull_request>.paths`](https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions#onpushpull_requestpull_request_targetpathspaths-ignore) — GitHub
