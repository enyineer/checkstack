# @checkstack/healthcheck-browser-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Export every shared name from one package

  Editors offered the same type from two packages. Each name now has one home, and importing it from anywhere else fails to compile.

  BREAKING CHANGES:

  - `Versioned`, `migrationChain`, `defineHook`, `secret`, `configString`, `configNumber`, `configBoolean`, `Logger`, `TransportClient`, the assertion types and the JSON schema helpers are exported by `@checkstack/common`, no longer also by `@checkstack/backend-api`.
  - `defineAutomationTemplate`, `entityRef`, `TargetDimension` and the related types are exported by `@checkstack/automation-common` only.
  - `SystemSignal`, `SystemSignalTone`, `SystemSignalsMap` and `signalStatusKind` are exported by `@checkstack/triage-common` only.
  - `NotificationSubject` and `SUBJECT_STATUS_EMOJI` are exported by `@checkstack/notification-common` only.
  - `CapabilityLevel` and its helpers, and `PluginSource`, are exported by `@checkstack/common` only.
  - `StorageSizeClass` and `AdapterCapabilities` are exported by `@checkstack/storage-common` only.
  - `CallEvent`, `CallOutcome`, `PlaceCallRequest` and `SpeechReply` are exported by `@checkstack/voice-common` only.
  - `DocumentVersioning` and `assertDocumentVersioning`, `ListServicesAcrossStreamsSchema` and `BROWSER_STEPS_KIND_ID` are no longer exported. `MAX_OTLP_VALUE_DEPTH` is exported by `@checkstack/otlp-wire` only.

- fe5dedc: @checkstack/healthcheck-browser-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `ENV_REFERENCE_REGEX`, `LOCATOR_STRATEGY_PRIORITY`, `MAX_EXPECT_TEXT_LENGTH`, `ParseExpectResult`, `SECRET_REFERENCE_REGEX`, `STEP_REFERENCE_REGEX`, `Token`, `browserStepsJsonSchema`, `checkStepFromExpectText`, `containsSecretReference`, `describeTarget`, `detectSensitiveFill`, `looksLikePasswordField`, `looksLikeToken`, `parseExpect`, `printCheckStep`, `printLocator`, `slugify`, `tokenizeExpect`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

### Minor Changes

- fe5dedc: Add the pure browser-check model: a versioned zod step schema (goto, click, fill, check, extract, script and more) with engine-neutral locators and ordered fallbacks, Chrome DevTools Recorder JSON import (noise cleanup, secret detection, suggested assertions) and export, a no-eval parser and printer for a Playwright `expect(...)` subset, and plain-language step sentences.
- fe5dedc: The steps field is now declared with the `browserSteps` field kind (`x-field-kind`) through `defineFieldKind`, and every step and locator field is described and bounded so the config passes the registration audit.

  Sensitive fills reference `${{ env.NAME }}` (the check's `secretEnv` mapping, like script checks) instead of `${{ secrets.NAME }}`. The `x-editor-kind` key is replaced by the field kind; this package is unreleased, so nothing in the wild breaks.

- fe5dedc: Found by running the browser check editor against the real `checkstack-browser` image.

  - A run with per-step screenshots failed with "Output validation failed": a screenshot's result-section id carried its (up to 200 character) caption, past the 100 character id cap. The id is now short (`<item>:screenshots:<n>`) and the caption stays in the label.
  - The browser image deleted every `test` folder in `node_modules`, including Playwright's own `lib/mcp/test`, so every browser run failed with "Cannot find module './mcp/test/browserBackend'". The strip now skips Playwright.
  - An acting step's element box is measured before the action, so the step drawer now draws it on the page BEFORE the step (and shows the page after it) instead of on the page after.
  - The editor shows why a test could not run next to the Test steps button, and exports the check's device as the recording's viewport (the device presets now live in `@checkstack/healthcheck-browser-common`, one table for the backend and the editor).
  - The result viewer's number keys now select display entries (a screenshot strip is one tab).

- fe5dedc: Check types explain themselves without technical words: every setting says what it is for and shows an example, and a type is called the same in the picker, in its check items and in the docs. Each type says what a check without a check item does. "Multi-step HTTP request" is a type of its own on the first screen, and templates are listed in the group they belong to. A browser check and a multi-step request warn when their steps may take longer than the whole check.

### Patch Changes

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: Time spans in the browser, IMAP, mail round-trip, MQTT and WebSocket check forms now use the shared duration field (a number with a unit picker and presets). The stored values and their units are unchanged, so existing checks keep working. The browser check drops two unused workspace dependencies, its test app titles are sentence case, and the recorder import reports "1 match" or "N matches" correctly.
- fe5dedc: Follow the id rules and the shared state helpers of the plugin runtime. No change in behavior.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/common@1.0.0
