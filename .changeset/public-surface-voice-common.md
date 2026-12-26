---
"@checkstack/voice-common": major
---

@checkstack/voice-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `COLUMN_WIDTH`, `DEFAULT_CALL_FLOW_NAME`, `INSTALL_VOICE_MESSAGE`, `PORT_DONE`, `VOICE_VARIABLE_NAMES`, `baseLanguage`, `edgeKey`, `edgeTargetOf`, `extractVariables`, `hasUnbalancedBraces`, `isCompiledKeypressNode`, `isPermissiveLicense`, `isRestrictiveLicense`, `languageTagsOf`, `languagesMatch`, `normalizeSpeech`, `pruneGraph`, `resolvePorts`, `sanitizeSpokenValue`, `uniqueNodeId`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
