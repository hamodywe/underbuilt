# The rules

Three rules. The first is the tool; the other two are the neighbours you find
while looking for it.

---

## `dependency-not-in-filter` — error

A path filter runs for changes to a package, and not for changes to something
that package depends on.

```yaml
# .github/workflows/api.yml
on:
  pull_request:
    paths:
      - 'apps/api/**'
```

```json
// apps/api/package.json
{ "dependencies": { "@shop/utils": "*" } }
```

**What it costs:** change `@shop/utils` and the API's tests do not run. The pull
request goes green, and that green is the absence of a test run rendered
identically to a passing one.

This is worse than a failing build. A failing build tells you something.

**How it is decided:** the filter's globs are matched against representative
paths inside each package. Whatever it matches, it *guards*. Then every
transitive dependency of each guarded package is checked against the same
filter. Anything the filter does not also match is a gap.

**The route is reported**, shortest-first:

```
@shop/web → @shop/ui → @shop/utils → @shop/logger  (packages/logger/)
```

`logger is missing` would leave you to work out why a change three hops away
should have run these tests.

**Fix:** add the paths. underbuilt prints the exact block:

```
add to this filter:
  - 'packages/logger/**'
  - 'packages/ui/**'
  - 'packages/utils/**'
```

Or stop maintaining the list by hand and compute the affected set from the
graph — which is what Turborepo, Nx and `--filter` flags exist for, and is the
only version of this that does not drift.

**Grouping:** one finding per filter per guarded package, not one per missing
dependency. A repository with one badly-filtered workflow gets one finding
rather than forty.

**Both filter shapes are checked.** Trigger `paths`, and `dorny/paths-filter`
steps — the pattern most guides recommend, where one `changes` job computes
outputs that later jobs gate on. The gap is identical in each, and a tool that
only read trigger `paths` would miss most real setups.

---

## `package-not-guarded` — warning

No path filter in any workflow covers this package.

**What it costs:** a change confined to it matches no filter, so none of the
filtered workflows run. Whether anything runs at all depends on your unfiltered
workflows.

This is frequently fine — a repository usually has at least one workflow with
no `paths:` that runs for everything, and that covers it. It is reported at
warning rather than error for exactly that reason.

It is *not* fine when every workflow is filtered, because then a change to that
package runs nothing.

**Fix:** add a filter that covers it, or confirm an unfiltered workflow already
does.

---

## `filter-matches-no-package` — info

Every path in a filter misses every package in the workspace.

**What it costs:** on its own, nothing. A filter guarding configuration,
documentation or a lockfile is normal and correct, which is why this only fires
when *no* path in the filter matches a package — never when some do.

When it does fire on a filter that was meant to guard a package, that package
has moved and the filter has not.

---

## What a clean report means

Two different sentences, because two different things are true:

| Message | Means |
| --- | --- |
| *Every filtered workflow also runs for changes to the packages it depends on.* | The fan-out is complete. |
| *No workflow filters by path, so every change runs everything.* | Nothing can be under-built. Also nothing is being saved. |

The second is a perfectly good answer. Path filters exist to save CI minutes,
and this tool exists so you know what they cost.

## Severity and exit codes

| Code | Meaning |
| ---: | --- |
| 0 | clean, or nothing at or above the threshold |
| 1 | findings at or above the threshold |
| 2 | bad usage, or a path that could not be read |

The default threshold is `error`, so `package-not-guarded` never breaks a build
unless you ask it to.

## Excluding a package

```sh
underbuilt --ignore @shop/docs-theme --ignore @shop/fixtures
```

Removes the package from the graph entirely — both as a consumer and as a
dependency. Useful for packages that genuinely need no CI: a docs theme, a
fixture bundle, a scratch app.

## A note on what counts as an edge

Any workspace package named in `dependencies`, `devDependencies` or
`peerDependencies`. Version ranges are ignored: `workspace:*`, `^1.0.0` and `*`
all mean the same thing here, which is *this edge exists*.

`devDependencies` count. A change to a package used only for building still
needs its consumers tested, and treating build-time edges as invisible is how a
broken build tool ships.

What does **not** count is an import that was never declared — a phantom
dependency, or a deep relative import reaching across a package boundary.
underbuilt trusts the manifests; `depcheck` and similar tools are what find the
gap between manifests and imports.
