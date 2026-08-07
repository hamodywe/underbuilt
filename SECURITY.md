# Security Policy

## Reporting a vulnerability

Please report security issues privately through
[GitHub Security Advisories](https://github.com/hamodywe/underbuilt/security/advisories/new)
rather than as a public issue.

Expect an acknowledgement within 72 hours and an assessment within seven days.

## Supported versions

The latest minor release receives security fixes. This project is pre-1.0.

## Scope

underbuilt reads manifests and workflow files and prints text. The following are
in scope:

- **Code execution while scanning.** Nothing in a scanned repository should ever
  be executed. `package.json` is parsed as JSON, workflows as YAML, and workflow
  expressions are never evaluated.
- **Denial of service.** A crafted repository that makes a scan hang or exhaust
  memory. The YAML parser has no alias mechanism at all, so the billion-laughs
  class is structurally impossible rather than mitigated; workspace glob
  expansion is depth-limited; and the graph walk marks nodes seen, so a
  dependency cycle terminates.
- **Path traversal.** Workspace globs decide which directories are read. A
  pattern that gets the tool to read outside the repository is in scope.
- **Report injection.** Terminal escape sequences in a package name or a glob
  that rewrite the screen.
- **Silent under-reporting.** A construction that makes a real gap invisible.
  Because this tool is used to decide whether CI is trustworthy, a reliable way
  to produce a false clean report is worth more to an attacker than a crash.

## Out of scope

- **A wrong verdict.** A missed gap or a false gap is a correctness bug and a
  genuinely useful report, but it is not a security issue.
- **CI configuration in repositories underbuilt scans.** That is the finding,
  not a vulnerability in this tool.

## This tool's posture

- **No network access.** There is none anywhere in the tool.
- **Nothing is executed.** No package scripts, no workflow steps, no build
  system. Manifests and workflows are read as data — which is also why
  underbuilt works on a repository whose dependencies are not installed.
- **Read-only.** underbuilt never writes to the repository it scans.
- **`node_modules` is never walked**, so a hostile transitive dependency is
  never read.
- **Zero runtime dependencies.** Installing it does not widen your supply chain.
- **No install script.**
- **Bounded traversal.** Workspace glob expansion stops at four levels, and
  hidden directories are skipped.
