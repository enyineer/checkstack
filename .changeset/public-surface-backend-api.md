---
"@checkstack/backend-api": major
---

@checkstack/backend-api exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/backend-api/host/dev-state`, which is for the platform only: `DevStatePaths`, `devStateEnvDefaults`, `devStatePaths`.
- Moved to `@checkstack/backend-api/host`, which is for the platform only: `ExtensionPointContribution`, `ExtensionPointListing`, `JobPayload`, `JobPayloadSchema`, `LegacyProcedureGoneError`, `RequestAuthenticator`, `SandboxPolicyProvider`, `assertNoSecretTemplatableConflict`, `checkContribution`, `clientDefinitionOf`, `createJobClaims`, `isOptionalClient`, `logSandboxCapabilitiesAtStartup`, `normalizeContribution`, `readGlobalSandboxDefault`, `registerSandboxPolicyProvider`, `resetSandboxPolicyProvider`, `unregisterAllRegistriesByOwner`, `writeGlobalSandboxDefault`.
- Moved to `@checkstack/backend-api/host/recording-proxy`, which is for the platform only: `REGISTRATION_METHOD`, `RegistrationRecorder`, `createRecordingProxy`.
- No longer exported, because no plugin used them: `GLOBAL_SANDBOX_DEFAULT_CONFIG_ID`, `JobClaims`, `MAX_RETRY_AFTER_MS`, `MIN_RETRY_AFTER_MS`, `PluginContext`, `SandboxUnavailableError`, `emitProcedureSignals`, `escapeLikePattern`, `formatSecretPath`, `globalSandboxDefaultSettings`, `listOwnedRegistryNames`.
- `unregisterAllRegistriesByOwner` and the sandbox policy provider are in `/host`, so a plugin cannot remove another plugin's contributions or replace the sandbox policy. Your registry's own `unregisterByOwner` stays.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
