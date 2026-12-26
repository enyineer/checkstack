---
"@checkstack/auth-common": major
---

@checkstack/auth-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `ACCESS_FACT_PROCEDURES`, `PRIVATE_OBJECT_IDS_CACHE_PREFIX`, `basePresetCapabilityIds`, `levelOfBasePreset`, `mcpOAuthSettingsForm`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
