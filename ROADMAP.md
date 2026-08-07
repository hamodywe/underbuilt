# Roadmap

A small tool with one join to get right.

## Now — 0.1.x

- False gaps, which are the noisiest failure mode. The most likely cause is a
  filter shape that is not read yet, so the list below leads with those.
- Windows path handling in workspace glob expansion, exercised on CI.

## Next — 0.2

- **More filter shapes.** `tj-actions/changed-files` and the `turbo-ignore`
  pattern are both common enough that not reading them produces a confidently
  wrong "no filters" reading. Everything downstream of the extraction is already
  shape-agnostic.
- **Reusable workflows.** A `uses:` pointing at another workflow is not opened,
  so filters declared there are invisible — the other main source of a false
  reading.
- **`turbo.json` and `nx.json`.** A repository already computing the affected
  set from the graph does not have this problem, and underbuilt should say so
  rather than reporting on filters that are no longer load-bearing.
- **`--fix`**, writing the missing paths into the workflow. The paths are
  already computed and printed; writing them is a small, mechanical, reviewable
  edit.

## Considering

Say so in an issue if one of these matters to you.

- **Declared-versus-actual imports.** underbuilt trusts the manifests. A phantom
  dependency — imported but never declared — is an edge that exists in reality
  and not in the graph, so it is a gap this tool cannot see. Finding those means
  parsing imports, which is a much larger tool; `depcheck` already does it, and
  consuming its output may be the better answer.
- **Modelling `if:` conditions on jobs**, since a job gated on something other
  than a paths-filter output may not run even when the filter fires.
- **A GitHub Action** that comments the gap on any pull request touching a
  manifest or a workflow — the moment a new edge is added and the filter is not
  updated.
- **Other CI systems.** The model is universal; only the filter syntax changes.
  GitLab's `rules:changes` is the obvious next one.

## Ruled out

- **Becoming a build system.** Turborepo and Nx compute the affected set, and
  that is the right fix for this problem. underbuilt exists to tell you that you
  need one — or that your hand-maintained filters have drifted — not to replace
  them.
- **Running the tests.** The gap is knowable statically.
- **Guessing which package a workflow is "for" from its name.** Inferring it
  from the filter needs no convention and works on repositories that follow
  nobody's layout. A naming heuristic would be right slightly more often on
  tidy repositories and wrong on exactly the messy ones that need this most.
- **Rewriting workflows unattended.** `--fix` above is opt-in and prints a diff;
  changing what runs in CI without being asked is not something a linter should
  do.

## When this tool is finished

When the common filter shapes are all read, reusable workflows are followed, and
the false-gap rate on real monorepos is near zero.

After that, releases only when a new change-detection pattern becomes common.

## Versioning

The `--json` report carries a `schemaVersion`; breaking changes to it are listed
in the [CHANGELOG](CHANGELOG.md).
