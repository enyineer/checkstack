---
"@checkstack/healthcheck-browser-common": major
---

@checkstack/healthcheck-browser-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `ENV_REFERENCE_REGEX`, `LOCATOR_STRATEGY_PRIORITY`, `MAX_EXPECT_TEXT_LENGTH`, `ParseExpectResult`, `SECRET_REFERENCE_REGEX`, `STEP_REFERENCE_REGEX`, `Token`, `browserStepsJsonSchema`, `checkStepFromExpectText`, `containsSecretReference`, `describeTarget`, `detectSensitiveFill`, `looksLikePasswordField`, `looksLikeToken`, `parseExpect`, `printCheckStep`, `printLocator`, `slugify`, `tokenizeExpect`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
