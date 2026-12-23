---
"@checkstack/status-page-common": major
---

@checkstack/status-page-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/status-page-common/host`, which is for the platform only: `publicEventDetailFromPath`.
- No longer exported, because no plugin used them: `CUSTOM_DOMAIN_TXT_PREFIX`, `WIDGET_EDITOR_PARTS_KEY`, `WIDGET_ID_NAMESPACE_ALIASES`, `editorPartValue`, `isResourceIdPlaceholder`, `resourceIdPlaceholder`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
