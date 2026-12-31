// The plugin-facing contract of the platform. A name is exported here only when
// a plugin author (or a platform plugin extending a contract) needs it.
//
// Other entry points:
//   `@checkstack/backend-api/host`    privileged wiring for the host and the
//                                     platform plugins that ship with it
//   `@checkstack/backend-api/sandbox` running user-authored scripts
//
// zod is NOT re-exported: import it from "zod" like any other library.

export { createServiceRef, type ServiceRef } from "./service-ref";
export {
  type ContributionIdMode,
  type ContributionRule,
  type ContributionRules,
  contributionHandle,
} from "./contribution";
export {
  type ExtensionPoint,
  type ExtensionPointFactory,
  type ExtensionPointOptions,
  createExtensionPoint,
  createSingleOwnerExtensionPoint,
} from "./extension-point";
export {
  type LegacyApi,
  type LegacyCall,
  type LegacyProcedure,
  legacyBareId,
  legacyGone,
  legacyInputFields,
  legacyOutput,
  legacyRename,
  legacyWholeList,
  withFields,
  withItemFields,
} from "./legacy-api";
export {
  type CreateOwnedRegistryOptions,
  type OwnedList,
  type OwnedListItem,
  type OwnedRegistry,
  type OwnedRegistryEntry,
  type OwnedRegistryIdMode,
  createOwnedList,
  createOwnedRegistry,
} from "./owned-registry";
export * from "./config-registry-validator";
export {
  type ApplicationUser,
  type AuthService,
  type AuthUser,
  type CapabilityRegistryService,
  type Fetch,
  type RealUser,
  type ResolvedResource,
  type ResourceInheritanceEdge,
  type ResourceResolver,
  type RpcClient,
  type ServiceUser,
  type ProcedureEffect,
  type UserTokenCredential,
  coreServices,
  namesToResources,
  resourceNamesOf,
} from "./core-services";
export * from "./infrastructure-extension-points";
export {
  type AfterPluginsReadyContext,
  type BackendPlugin,
  type BackendPluginRegistry,
  type CleanupContext,
  type CleanupHandler,
  type CleanupReason,
  type ClientsContext,
  type DatabaseDeps,
  type Deps,
  type InitResultContext,
  type PluginReadinessCheck,
  type RegisterResourceOptions,
  type ResolvedDeps,
  type ResourceRegistration,
  type ResourceRuntime,
  type SafeDatabase,
  type ShutdownContext,
  type ShutdownHook,
  type UserDeletedContext,
  createBackendPlugin,
} from "./plugin-system";
export * from "./run-once";
export * from "./upgrade-step";
export {
  type ErasedWorker,
  type JobDefinition,
  type JobNames,
  type JobRunContext,
  type JobSchedule,
  type JobSpec,
  type ResolvedJobNames,
  type WorkerDefinition,
  type WorkerHandle,
  type WorkerRegistrar,
  type WorkerSpec,
  eraseWorker,
  resolveJobNames,
} from "./jobs";
export * from "./errors";
export {
  type ClientsSpec,
  type OptionalClient,
  type ResolvedClients,
  optional,
} from "./clients";
export * from "./scoped-transaction";
export * from "./owned-rows";
export {
  getPlatformMeter,
  type MetricAttributes,
  type MetricCounter,
  type MetricHistogram,
  type MetricOptions,
  type PlatformMeter,
} from "./instrumentation";
export * from "./request-timeout";
export * from "./config-limits";
export * from "./config-audit";
export {
  SecretReentryError,
  listConfigSecrets,
  mergeConfigSecrets,
  redactConfigSecrets,
  storedSecretFieldsOf,
  visitConfigSecrets,
  type ConfigSecretLeaf,
  type SecretPathSegment,
} from "./config-secrets";
export {
  renderTemplatableConfig,
} from "./render-templatable-config";
export * from "./config-service";
export { healStoredConfigs } from "./heal-stored-configs";
export { readConfigView, type ConfigView } from "./config-view";
// `autoAuthMiddleware` and `correlationMiddleware` are deliberately NOT
// re-exported: routers get them through `implementContract` / `rpc.implement`.
export {
  isServiceAllowedByScope,
  readScopeOf,
  resolveCallerReadScope,
  implementContract,
  type EmitHookFn,
  type BroadcastSignalFn,
  type RpcContext,
  type UserRpcContext,
  type ServiceRpcContext,
  type ReadScopeHandle,
  type RegisterRouterOptions,
  type RpcService,
  type ContractRouter,
} from "./rpc";
export { releaseDeletedGrants } from "./release-grants";
export { listAccessibleInBatches } from "./access-id-batches";
export {
  credentialAllowsEffect,
  credentialCoversRule,
  isDelegatedCaller,
} from "./delegated-credential";
export {
  resolveProcedureEmissions,
} from "./procedure-emits";
export {
  runDeclaredProcedureEffects,
  type WriteCaller,
} from "./declared-effects";
export type { GitOpsLockService } from "./gitops-lock";
export * from "./read-scope-sql";
export * from "./hooks";
export * from "./resource-lifecycle";
export type { EventBus, HookListener, OutboxExecutor } from "./event-bus-types";
export * from "./actor";
export {
  DEFAULT_RETRY_AFTER_MS,
  parseRetryAfter,
} from "./retry-after";
export {
  formatVerificationCode,
  normalizeVerificationCode,
  type VerificationChallengeInfo,
  type VerificationConfirmInput,
  type VerificationConfirmResult,
  type VerificationIssueInput,
  type VerificationIssueResult,
  type VerificationService,
} from "./verification";
export { type RateLimitVerdict, type RateLimiterService } from "./rate-limiter";
export * from "./readable-object-ids";
export * from "./oauth-handler";
export * from "./transport-stage";
export * from "./tdigest";
export type { AdvisoryLockHandle, AdvisoryLockService } from "./advisory-lock";
export * from "./bearer-token";
export * from "./public-host";
export * from "./public-path";
export {
  DEFAULT_EGRESS_DENY_CIDRS,
  LINK_LOCAL_AND_METADATA_CIDRS,
  SsrfBlockedError,
  findBlockingCidr,
  resolveAndValidateAddresses,
  resolveAndValidateHost,
  type ResolvedAddresses,
  type ResolvedTarget,
} from "./ssrf-guard";
export * from "./guarded-fetch";
export {
  boundedFetch,
  createBoundedFetch,
  DEFAULT_MAX_RESPONSE_BYTES,
  readTruncatedText,
  withBoundedBody,
} from "./response-cap";
// The proxy (from HTTP(S)_PROXY / NO_PROXY) that applies to a URL, for
// protocol checks that open their own connection (WebSocket).
export { resolveEgressProxy } from "./external-fetch";
export {
  forwardableAuthHeadersFrom,
  createUserScopedRpcClient,
} from "./user-rpc-client";
export type { InstanceRuntime } from "./instance-runtime";
export type { LoadedPluginInfo, PlatformInfo } from "./platform-info";
export {
  resolveOutboundCaIf,
  withTrustCheckstackCertificates,
} from "./outbound-tls-trust";
export { withDecryptedField } from "./config-secret-migration";
export type {
  InternalSecretsService,
  SecretMaskingContext,
  SecretResolutionResult,
  SecretResolverService,
  SecretsService,
} from "./secrets-service";
export { EMPTY_MASKING_CONTEXT } from "./secrets-service";
export type { RegisterSettingsOptions } from "./settings-router";
export {
  containsPattern,
  prefixPattern,
} from "./like-pattern";
export * from "./late-bound-hook";
export * from "./patch-field";
// Contribute a plugin install source (shown as a tab in the install UI).
export {
  pluginInstallerExtensionPoint,
  type FetchedTarball,
  type InstalledArtifact,
  type PluginInstaller,
  type PluginInstallerExtensionPoint,
} from "./plugin-source";
export * from "./staleness";
export { PEER_IP_HEADER } from "./peer-ip";
