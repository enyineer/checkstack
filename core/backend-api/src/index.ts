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
export * from "./contribution";
export * from "./extension-point";
export * from "./legacy-api";
export * from "./owned-registry";
export * from "./config-registry-validator";
export * from "./core-services";
export * from "./infrastructure-extension-points";
export * from "./plugin-system";
export * from "./run-once";
export * from "./upgrade-step";
export * from "./jobs";
export * from "./job-claims";
export * from "./errors";
export * from "./clients";
export * from "./scoped-transaction";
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
export * from "./zod-config";
export {
  SecretReentryError,
  formatSecretPath,
  listConfigSecrets,
  mergeConfigSecrets,
  redactConfigSecrets,
  storedSecretFieldsOf,
  visitConfigSecrets,
  type ConfigSecretLeaf,
  type SecretPathSegment,
} from "./config-secrets";
export * from "./render-templatable-config";
export * from "./config-service";
export { healStoredConfigs } from "./heal-stored-configs";
export { readConfigView, type ConfigView } from "./config-view";
export { toJsonSchema, toInputJsonSchema } from "@checkstack/common";
export * from "./config-versioning";
// `autoAuthMiddleware` and `correlationMiddleware` are deliberately NOT
// re-exported: routers get them through `implementContract` / `rpc.implement`.
export {
  isServiceAllowedByScope,
  readScopeOf,
  resolveCallerReadScope,
  DEFAULT_MAX_REQUEST_BODY_BYTES,
  implementContract,
  type EmitHookFn,
  type BroadcastSignalFn,
  type RpcContext,
  type UserRpcContext,
  type ServiceRpcContext,
  type ProcedureMetadata,
  type ReadScopeHandle,
  type RegisterRouterOptions,
  type RpcService,
  type ContractRouter,
} from "./rpc";
export { releaseDeletedGrants } from "./release-grants";
export * from "./procedure-emits";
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
export * from "./retry-after";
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
export * from "./assertions";
export * from "./transport-stage";
export * from "./chart-metadata";
export * from "./transport-client";
export * from "./tdigest";
export type { AdvisoryLockHandle, AdvisoryLockService } from "./advisory-lock";
export * from "./bearer-token";
export * from "./public-host";
export * from "./public-path";
export {
  DEFAULT_EGRESS_DENY_CIDRS,
  SsrfBlockedError,
  findBlockingCidr,
  resolveAndValidateAddresses,
  resolveAndValidateHost,
  type ResolvedAddresses,
  type ResolvedTarget,
} from "./ssrf-guard";
export * from "./guarded-fetch";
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
export type { RegisterSettingsOptions } from "./settings-router";
export * from "./like-pattern";
export * from "./late-bound-hook";
export * from "./patch-field";
// Contribute a plugin install source (shown as a tab in the install UI).
export {
  pluginInstallerExtensionPoint,
  type PluginInstaller,
  type PluginInstallerExtensionPoint,
} from "./plugin-source";
export * from "./staleness";
