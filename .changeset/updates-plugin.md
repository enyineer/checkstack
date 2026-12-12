---
"@checkstack/updates-common": minor
"@checkstack/updates-backend": minor
"@checkstack/updates-frontend": minor
"@checkstack/common": patch
---

Add the `updates` platform plugin: a daily check for newer Checkstack releases with a selectable release line (stable or release candidates), an optional admin notification per new version, and a settings page at **Settings > Platform > Updates** with a "Check now" action. `CHECKSTACK_UPDATE_CHECK=off` forces the check off. An "Update available: <version>" line appears on the About page for callers who can read the status.

`@checkstack/common` reserves the `/settings` mount for the `updates` and `outbound-proxy` plugins (settings-only plugins, like `usage-reporting`).
