# tight-filters

The same shape, filtered correctly.

`api.yml` guards `@shop/api` and also lists `packages/utils` and
`packages/logger` — everything the app depends on, transitively. A change
anywhere in that subgraph runs the API's tests.

`everything.yml` has no path filter, so it runs for every change. That is what
covers `@shop/logger` and `@shop/utils` when they are changed on their own.

underbuilt reports nothing here, and the suite asserts it. A rule that fired on
the repository doing everything right would fire everywhere.
