/**
 * `@checkstack/backend-api/host`: the privileged surface of the platform.
 *
 * Everything here wires the host itself (the composition root in
 * `@checkstack/backend`) or is shared only between the platform plugins that
 * ship with it (auth, secrets, outbound-proxy, satellite, ...). A DOMAIN plugin
 * has no use for any of it and must not import this entry point: the
 * repo guard `scripts/host-imports.test.ts` fails the build when one does, and
 * the host refuses to resolve the `hostServices` for a runtime-installed plugin.
 *
 * It carries no stability promise to third-party plugin authors; the
 * plugin-facing contract is the package root (`@checkstack/backend-api`).
 */
export { hostServices } from "./host-services";
export type { HostEventBus } from "./event-bus-types";
export { createHostServiceRef } from "./service-ref";
export type {
  PluginIntrospection,
  PluginResourceKind,
} from "./plugin-introspection";

// Instance identity and the lock pool the host builds the services from.
export {
  createInstanceRuntime,
  parseInstanceNamespace,
  instanceNamespaceSchema,
} from "./instance-runtime";
export {
  createAdvisoryLockService,
  type AdvisoryLockPool,
  type AdvisoryLockPoolClient,
} from "./advisory-lock";

// Platform metric instruments recorded by the scoped-db proxy.
export {
  dbTransactionsCounter,
  dbQueriesCounter,
  dbQueryDurationHistogram,
  dbTransactionDurationHistogram,
} from "./instrumentation";

export { installProcessErrorHandlers } from "./process-errors";
export {
  assertRouterGuarded,
  DEFAULT_MAX_REQUEST_BODY_BYTES,
  findUnguardedProcedures,
} from "./rpc";
// The one environment and the one contract check every plugin goes through,
// shared by the plugin manager and `createTestPlugin`.
export {
  createPluginEnv,
  assertCapabilitiesOwnedBy,
  type PluginEnv,
  type PluginEnvSink,
} from "./plugin-env";
export {
  validatePluginContract,
  assertNoContractIssues,
  type ContractIssue,
} from "./contract-validation";

export { assertHookEmittable } from "./hook-ownership";

// Settings plumbing behind `env.registerSettings`.
export { createSettingsService } from "./settings-service";
export { createSettingsRouter } from "./settings-router";

// Outbound networking: the egress proxy and trust providers the
// outbound-proxy plugin installs, and the fetch built on them.
export {
  setOutboundProxyProvider,
  setOutboundTrustProvider,
  resolveOutboundProxy,
  resolveOutboundCa,
  installGlobalFetchTrust,
  type OutboundProxyConfig,
  type OutboundProxyProvider,
  type OutboundTrustProvider,
} from "./outbound-tls-trust";
export {
  createExternalFetch,
  resolveEgressProxy,
  type CreateExternalFetchOptions,
  type ExternalFetch,
} from "./external-fetch";

// RPC client minting and the process-wide error sink.
export { createVersionedRpcClient } from "./user-rpc-client";
export { createInstanceFetch } from "./instance-fetch";
export { correlationHeaders } from "./correlation-context";
export {
  onUnhandledError,
  notifyUnhandledError,
  type UnhandledErrorEvent,
} from "./unhandled-error-sink";
export {
  stripPublicSchemaFromSql,
  prepareRuntimeMigrationsFolder,
} from "./migrations-folder";
export {
  killTrackedSubprocesses,
  trackedSubprocessCount,
  type KillableSubprocess,
} from "./tracked-subprocess";

// Plugin installation and the artifact store.
export type { PluginInstallerRegistry } from "./plugin-source";
export type { PluginArtifactStore } from "./plugin-artifact-store";
export type {
  WebSocketRouteRegistry,
  WebSocketRouteHandler,
  WebSocketRouteStore,
  WsConnection,
  WsConnectionHandlers,
} from "./ws-registry";
export type {
  ReadinessCheck,
  ReadinessCheckResult,
  ReadinessRegistry,
} from "./readiness-registry";
export type { ContractRegistry } from "./contract-registry";
export { ResourceResolverRegistry } from "./resource-resolver";
export {
  ResourceInheritanceRegistry,
  type InheritanceLinksListener,
} from "./resource-inheritance";

// Encryption at rest (the platform's master key) and the secret-resolution
// internals the secrets plugin implements.
export { encrypt, decrypt, isEncrypted, DecryptionError } from "./encryption";
export {
  decryptConfigSecrets,
  encryptConfigSecrets,
  hasUnencryptedSecret,
} from "./config-secrets";

// Verification service internals (limits, schemas, message rendering).
export {
  VERIFICATION_CODE_LENGTH,
  VERIFICATION_DEFAULT_TTL_MS,
  VERIFICATION_MIN_TTL_MS,
  VERIFICATION_MAX_TTL_MS,
  VERIFICATION_DEFAULT_MAX_ATTEMPTS,
  VERIFICATION_MAX_ATTEMPTS_LIMIT,
  VERIFICATION_ISSUES_PER_USER_PER_HOUR,
  VERIFICATION_ISSUES_PER_SUBJECT_PER_HOUR,
  VerificationPurposeSchema,
  VerificationContextSchema,
  VerificationIssueInputSchema,
  buildVerificationMessage,
} from "./verification";
export { RATE_LIMIT_MAX_WINDOW_MS } from "./rate-limiter";

export { clientDefinitionOf, isOptionalClient } from "./clients";
export { checkContribution, normalizeContribution } from "./contribution";
export type {
  ExtensionPointContribution,
  ExtensionPointListing,
} from "./extension-point";
export { createJobClaims } from "./job-claims";
export { type JobPayload, JobPayloadSchema } from "./jobs";
export { LegacyProcedureGoneError } from "./legacy-api";
export { assertNoSecretTemplatableConflict } from "./render-templatable-config";
export type { RequestAuthenticator } from "./types";
export { unregisterAllRegistriesByOwner } from "./owned-registry";
export {
  registerSandboxPolicyProvider,
  resetSandboxPolicyProvider,
  type SandboxPolicyProvider,
} from "./script-sandbox/provider";
export {
  readGlobalSandboxDefault,
  writeGlobalSandboxDefault,
} from "./script-sandbox/global-default";
export { logSandboxCapabilitiesAtStartup } from "./script-sandbox/observability";
export { stampPeerIp } from "./peer-ip";
