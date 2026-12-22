---
"@checkstack/scripts": minor
"create-checkstack-plugin": patch
"@checkstack/dev-server": patch
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-execution": patch
"@checkstack/notification-backend": patch
---

`doctor` (and so `pack`) finds what only an installed instance showed before: a `schema.ts` that is ahead of the migrations, a team-scoped resource that is never registered, a contract rule the host refuses, and a plugin id that belongs to a built-in plugin. The scaffolder refuses those ids too.

- A health check strategy or collector whose methods destructure only what they use registers without a type error; `CollectorExecuteParams` types the parameter.
- The alert types of a plugin installed at runtime are saved right away. Before, their notifications failed until the next restart.
- A `dispose()` handle kept from before an upgrade no longer withdraws the new version's strategy or collector.
