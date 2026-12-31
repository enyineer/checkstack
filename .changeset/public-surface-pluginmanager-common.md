---
"@checkstack/pluginmanager-common": major
---

@checkstack/pluginmanager-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/pluginmanager-common/host`, which is for the platform only: `pluginmanagerCapabilities`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
