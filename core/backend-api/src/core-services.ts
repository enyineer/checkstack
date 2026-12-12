import type { GitOpsLockService } from "./gitops-lock";
import { createServiceRef } from "./service-ref";
import type { RpcService } from "./rpc";
import type { HealthCheckRegistry } from "./health-check";
import type { CollectorRegistry } from "./collector-registry";
import type { QueueManager } from "@checkstack/queue-api";
import type { CacheManager } from "@checkstack/cache-api";
import type { ConfigService, SettingsService } from "./config-service";
import type { SecretsService } from "./secrets-service";
import type { SignalService } from "@checkstack/signal-common";
import { SafeDatabase } from "./plugin-system";
import { Logger, Fetch, AuthService, RpcClient } from "./types";
import type { PluginInstallerRegistry } from "./plugin-source";
import type { PluginArtifactStore } from "./plugin-artifact-store";
import type { EventBus } from "./event-bus-types";
import type { WebSocketRouteRegistry } from "./ws-registry";
import type { ReadinessRegistry } from "./readiness-registry";
import type { AdvisoryLockService } from "./advisory-lock";
import type { ResourceResolverRegistry } from "./resource-resolver";
import type { InstanceRuntime } from "./instance-runtime";
import type { ContractRegistry } from "./contract-registry";
import type { PlatformInfo } from "./platform-info";
import type { VerificationService } from "./verification";
import type { RateLimiterService } from "./rate-limiter";

export * from "./types";
export * from "./resource-resolver";
export * from "./resource-inheritance";

export const authenticationStrategyServiceRef = createServiceRef<unknown>(
  "internal.authenticationStrategy",
);

export const coreServices = {
  database:
    createServiceRef<SafeDatabase<Record<string, unknown>>>("core.database"),
  logger: createServiceRef<Logger>("core.logger"),
  fetch: createServiceRef<Fetch>("core.fetch"),
  auth: createServiceRef<AuthService>("core.auth"),
  healthCheckRegistry: createServiceRef<HealthCheckRegistry>(
    "core.healthCheckRegistry",
  ),
  collectorRegistry: createServiceRef<CollectorRegistry>(
    "core.collectorRegistry",
  ),
  /**
   * Cross-plugin resource name/search registry. Owning plugins register a
   * resolver for their team-scopable resource types at init; the auth backend
   * reads it to render team grants by name and to power the grant picker.
   */
  resourceResolverRegistry: createServiceRef<ResourceResolverRegistry>(
    "core.resourceResolverRegistry",
  ),
  /**
   * Live, read-only view of every plugin's contract router, with change
   * notifications for runtime plugin install/removal.
   */
  contractRegistry: createServiceRef<ContractRegistry>("core.contractRegistry"),
  /**
   * Per-source installer registry used by the runtime plugin system.
   * Indexed by `PluginSource["type"]` (npm, tarball, github, catalog).
   */
  pluginInstallerRegistry: createServiceRef<PluginInstallerRegistry>(
    "core.pluginInstallerRegistry",
  ),
  /**
   * Persistent tarball store backing fresh-instance bootstrap and
   * cross-instance artifact sharing.
   */
  pluginArtifactStore: createServiceRef<PluginArtifactStore>(
    "core.pluginArtifactStore",
  ),
  rpc: createServiceRef<RpcService>("core.rpc"),
  rpcClient: createServiceRef<RpcClient>("core.rpcClient"),
  /**
   * Factory for an RPC client that authenticates as a specific APPLICATION
   * (service account), not as the trusted service. The returned client mints a
   * short-lived, backend-signed app-principal token; the live router resolves
   * it to an `application` principal subject to the FULL access-rule and
   * team-scope enforcement (never the service short-circuit). Used by the
   * automation dispatch engine to run an automation as its configured `runAs`.
   *
   * Trusted infra: callable only by backend plugin code. The authority to bind
   * a given application is gated separately when the automation is saved.
   */
  rpcClientAs: createServiceRef<(applicationId: string) => Promise<RpcClient>>(
    "core.rpcClientAs",
  ),
  /**
   * Factory for an RPC client that authenticates as a specific USER, resolved
   * live (current roles, access rules and team grants) on every request. For
   * trusted infrastructure that has already verified who a person is out of
   * band, e.g. a signed chat-platform button click mapped to a linked user:
   * the call then runs through the SAME access-rule and team-scope enforcement
   * as if the user had made it in the UI. Never use it with an unverified
   * user id: whoever can name a user id through this factory acts as them.
   */
  rpcClientAsUser: createServiceRef<(userId: string) => Promise<RpcClient>>(
    "core.rpcClientAsUser",
  ),
  queueManager: createServiceRef<QueueManager>("core.queueManager"),
  config: createServiceRef<ConfigService>("core.config"),
  /** Typed reads/writes of the plugin's `defineSettings` definitions. */
  settings: createServiceRef<SettingsService>("core.settings"),
  /**
   * The one secrets facade: resolve `${{ secrets.NAME }}` references and a
   * run's secret env, and read or write platform-internal credentials.
   * Provided by the secrets plugin. See {@link SecretsService}.
   */
  secrets: createServiceRef<SecretsService>("core.secrets"),
  eventBus: createServiceRef<EventBus>("core.eventBus"),
  signalService: createServiceRef<SignalService>("core.signalService"),
  /**
   * Whether an object is managed by a GitOps repository. Provided by the
   * GitOps plugin; the RPC pipeline reads it to enforce a procedure's
   * `meta.gitops` lock. See {@link GitOpsLockService}.
   */
  gitopsLock: createServiceRef<GitOpsLockService>("core.gitopsLock"),
  wsRegistry: createServiceRef<WebSocketRouteRegistry>("core.wsRegistry"),
  cacheManager: createServiceRef<CacheManager>("core.cacheManager"),
  readinessRegistry: createServiceRef<ReadinessRegistry>(
    "core.readinessRegistry",
  ),
  /**
   * Postgres advisory-lock service backed by a dedicated pooled client, so
   * session-level locks keep connection affinity across acquire/release.
   * See {@link AdvisoryLockService}.
   */
  advisoryLock: createServiceRef<AdvisoryLockService>("core.advisoryLock"),
  /**
   * Identifies which INSTANCE this backend runs as, so plugins can namespace
   * any state they keep on shared external infrastructure (redis/BullMQ keys,
   * shared cache prefixes, consumer groups). The default instance carries the
   * empty namespace; a secondary instance (e.g. the PR-preview instance)
   * carries a non-empty slug. See {@link InstanceRuntime}.
   */
  instanceRuntime: createServiceRef<InstanceRuntime>("core.instanceRuntime"),
  /**
   * Read-only platform facts (release version, loaded plugins) for platform
   * plugins that cannot import `@checkstack/backend`. See {@link PlatformInfo}.
   */
  platformInfo: createServiceRef<PlatformInfo>("core.platformInfo"),
  /**
   * Generic 6-digit verification codes bound to a signed-in user: issue,
   * hashed storage, expiry, attempt limits, shared rate limits and an audit
   * trail. The caller delivers the code. See {@link VerificationService}.
   */
  verification: createServiceRef<VerificationService>("core.verification"),
  /**
   * Cluster-wide fixed-window rate limits, counted atomically in Postgres
   * (the verification issue limits' primitive), keys namespaced per plugin.
   * See {@link RateLimiterService}.
   */
  rateLimiter: createServiceRef<RateLimiterService>("core.rateLimiter"),
};
