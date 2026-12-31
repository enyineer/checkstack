---
"@checkstack/embed-backend": minor
"@checkstack/backstage-backend": minor
---

Fix a leak in the embed widgets and add environment and system names to the instance widgets. A widget's `resolve` context now carries the viewer's own `userClient` next to the service `rpcClient`, plus `systemNames`, the resolved `environmentId` and the request `filter`. The widgets read record data through `userClient`, so the owning plugin's own read filter applies exactly as in Checkstack's UI (a team-private incident or maintenance window, a problem kind the viewer may not read, a health check or dashboard they cannot open); previously the service client exempted every per-record filter and a viewer of a readable system saw them. A guard test fails when a widget reads with `context.rpcClient`. The entity-link provider resolves the request's environment name to an environment id and narrows the instance systems to it (an instance with no environment of that name is not narrowed), and supplies the readable systems' names.
