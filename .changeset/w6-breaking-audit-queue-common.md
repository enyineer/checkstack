---
"@checkstack/queue-common": minor
---

Breaking-change audit for `@checkstack/queue-common` routes.

BREAKING CHANGES:

- `queueRoutes.routes.config` is removed. The queue settings live on Settings > Platform > Queue and cache: use `queueRoutes.routes.settings` (`/settings/queue-and-cache`) or `queueRoutes.routes.settingsSection` with `{ section: "queue" | "cache" }`. The old `/infrastructure/config?tab=*` URLs redirect.
