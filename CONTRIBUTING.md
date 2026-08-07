# Contributing

Thank you for considering it. This tool does one thing: join a monorepo's
dependency graph to its CI path filters, and report where they disagree. The
most valuable contribution is telling us when that join is wrong.

## The most useful issue you can open

A **wrong verdict**:

- a gap reported that is not real — the workflow does run for that change, or
- a clean report on a repository that is under-building.

The second is the dangerous one. A tool that misses a gap is worse than no tool,
because it is reassuring — and the whole point is to find this before a
shared-package change ships untested.

Include the workspace declaration, the relevant `package.json` dependency
blocks, and the workflow's `on:` block or `dorny/paths-filter` step.

## Getting set up

```sh
git clone https://github.com/hamodywe/underbuilt
cd underbuilt
npm install
npm test
```

No build step for development:

```sh
node src/cli.ts examples/leaky-filters
node src/cli.ts examples/tight-filters
```

Node 22.18 or newer is needed to run the TypeScript sources directly. The
published package is compiled and supports Node 20.10.

## Before opening a pull request

```sh
npm run typecheck   # must be clean
npm test            # must be green
npm run build       # must succeed
```

## House rules

**Zero runtime dependencies.** Including the YAML parser and the glob matcher.
The parser has no alias mechanism at all, so alias-expansion denial of service
is structurally impossible rather than mitigated.

**Infer what a filter guards from the filter.** Not from a job name, not from a
directory convention. The moment this tool starts assuming a layout it stops
working on the repositories that most need it.

**Report the route, not just the name.** A gap three hops away needs its chain
shown, or nobody can tell whether it is real.

**Err toward reporting.** Between a false gap and a missed one, prefer the false
gap — a missed gap is a green build that means nothing, which is the exact thing
being hunted.

**A partial parse is not a parse.** A workflow with an unsupported construct is
reported, never analysed in part. Treating it as unfiltered is the
safe-*looking* answer and the wrong one.

**The tight fixture must stay silent.** `examples/tight-filters` does everything
right and the suite asserts zero findings. A rule that fires there fires
everywhere.

**Deterministic and offline.** No network, nothing executed, nothing written.
Two runs over the same repository produce identical output.

## Adding a filter shape

Filters are read in `src/workflow/filters.ts`. If your CI uses a shape neither
trigger `paths` nor `dorny/paths-filter` covers — another change-detection
action, a `turbo`-driven matrix — that is a genuinely useful addition.

1. Extract it into `PathFilter[]` with the right `origin`.
2. Set `key` when one workflow can hold several independent filters; the report
   labels them with it.
3. Add a fixture workflow and a test.

The rest of the analysis is shape-agnostic on purpose.

## Adding a rule

1. Emit it from `buildFindings` in `src/analyze.ts`.
2. Write `consequence` as what ships untested, not as a configuration
   complaint.
3. Add a test that it fires, and a test that it does **not** fire on
   `examples/tight-filters`.
4. Document it in `docs/rules.md` and the README table.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/). Types in use:
`feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`.

Breaking changes use `!` and a `BREAKING CHANGE:` footer.

## Code of conduct

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
