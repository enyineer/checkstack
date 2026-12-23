---
"@checkstack/signal-common": major
---

@checkstack/signal-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/signal-common/host`, which is for the platform only: `PLUGIN_DEREGISTERED`, `PLUGIN_INSTALLED`, `PLUGIN_SIGNAL_SCOPE`, `SIGNAL_SCOPE_META_KEY`, `signalScopeMeta`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
