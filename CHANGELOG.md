# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The `--json` report carries a `schemaVersion`. Anything that would break a
consumer reading it — removing a field, changing a type, changing what a value
means — increments that number and is listed here as a breaking change. Adding a
field does not, so consumers should ignore keys they do not recognise.

## [Unreleased]

## [0.1.0] — 2026-08-07

First release.

### Added

- Detection of monorepo CI path filters that guard a package without guarding
  what it depends on — the *under-building* gap, where a shared-package change
  ships without running the tests that would have caught it.
- Workspace discovery from `package.json` `workspaces` (array and Yarn 1's
  nested form) and `pnpm-workspace.yaml`, with the internal dependency graph
  built from `dependencies`, `devDependencies` and `peerDependencies`.
- Transitive graph walking, breadth-first, so each gap reports the **shortest
  route** — `@shop/web → @shop/ui → @shop/utils → @shop/logger` — rather than
  only the missing name.
- Both filter shapes: trigger `paths` / `paths-ignore`, and `dorny/paths-filter`
  steps, which is the pattern most monorepo guides recommend and which a tool
  reading only trigger filters would miss entirely.
- Which package a filter guards is inferred from the filter itself, so no
  job-naming convention or repository layout is assumed.
- Exclusion applied after matching, as GitHub applies it, so a broad
  `paths-ignore` that swallows a dependency is caught.
- A paste-ready block of the exact paths to add, since working out which paths
  is most of the work in fixing this.
- `package-not-guarded` and `filter-matches-no-package` for the neighbouring
  problems found on the way.
- Workflows that cannot be parsed completely are reported rather than analysed
  in part — a partial read would report a workflow as unfiltered, which is the
  safe-looking answer and the wrong one.
- Terminal and `--json` reporters, `--verbose`, `--ignore`, `--fail-on`.

[Unreleased]: https://github.com/hamodywe/underbuilt/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/hamodywe/underbuilt/releases/tag/v0.1.0
