## What and why

<!-- What changes, and what problem it solves. The diff says what; this is for why. -->

Closes #

## Checks

- [ ] `npm run typecheck` is clean
- [ ] `npm test` is green
- [ ] `npm run build` succeeds

## House rules

- [ ] No new runtime dependencies (`dependencies` is still empty)
- [ ] Nothing in a scanned repository is executed, and `node_modules` is still
      never walked
- [ ] No network access, no writes — two runs still produce identical output
- [ ] What a filter guards is still inferred from the filter, not from a job
      name or a directory convention

## If this changes what is reported

- [ ] `examples/tight-filters` still produces **zero** findings. A rule that
      fires on the repository doing everything right fires everywhere
- [ ] `examples/leaky-filters` still reports 5 gaps across both filter shapes,
      with the four-hop route intact
- [ ] A workflow that cannot be fully parsed is still reported rather than
      treated as unfiltered
- [ ] `docs/rules.md` and the README table updated

## If this adds a filter shape

- [ ] Extracted into `PathFilter[]` with the right `origin`, so everything
      downstream stays shape-agnostic
- [ ] A fixture workflow and a test were added

## If this changes the `--json` report

- [ ] Fields were added, not removed or retyped — or `schemaVersion` was
      incremented and the CHANGELOG says so
