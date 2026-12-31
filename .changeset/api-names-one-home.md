---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/automation-backend-api": major
"@checkstack/catalog-common": major
"@checkstack/dashboards-common": major
"@checkstack/notification-backend-api": major
"@checkstack/logstream-common": major
"@checkstack/pluginmanager-common": major
"@checkstack/storage-backend-api": major
"@checkstack/tips-common": major
"@checkstack/tracestream-common": major
"@checkstack/voice-backend-api": major
"@checkstack/healthcheck-browser-common": major
---

Export every shared name from one package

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
