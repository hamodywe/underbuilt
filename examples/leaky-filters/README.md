# leaky-filters

A fixture. Two workflows, two shapes of the same bug.

```sh
node ../../src/cli.ts examples/leaky-filters
```

The graph:

```
@shop/api  →  @shop/utils  →  @shop/logger
@shop/web  →  @shop/ui     →  @shop/utils  →  @shop/logger
```

| Workflow | Guards | Never runs for a change to |
| --- | --- | --- |
| `api.yml` — trigger `paths` | `@shop/api` | `@shop/utils`, `@shop/logger` |
| `web.yml` — `dorny/paths-filter` | `@shop/web` | `@shop/ui`, `@shop/utils`, `@shop/logger` |

Change a validation function in `@shop/utils` and **neither app is tested**.
Both pull requests go green. Nothing anywhere reports that the tests which would
have caught it did not run.

`@shop/docs-theme` is guarded by nothing at all, which is a different problem
and reported separately.

Both workflow shapes are here on purpose: a tool that only reads trigger
`paths` misses `web.yml`, and `dorny/paths-filter` is the pattern most guides
recommend.
