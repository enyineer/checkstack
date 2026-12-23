import {
  corePlugin,
  Logger,
} from "@checkstack/common";
import type { GitOpsLockService } from "./gitops-lock";
import { createServiceRef } from "./service-ref";
import type { RpcService } from "./rpc";
import type { QueueManager } from "@checkstack/queue-api";
import type { CacheManager } from "@checkstack/cache-api";
import type { ConfigService, SettingsService } from "./config-service";
import type { SecretsService } from "./secrets-service";
import type { SignalService } from "@checkstack/signal-common";
import { SafeDatabase } from "./plugin-system";
import { Fetch, AuthService, RpcClient } from "./types";
import type { EventBus } from "./event-bus-types";
import type { AdvisoryLockService } from "./advisory-lock";
import type { InstanceRuntime } from "./instance-runtime";
import type { PlatformInfo } from "./platform-info";
import type { VerificationService } from "./verification";
import type { RateLimiterService } from "./rate-limiter";
import type { CapabilityDefinition } from "@checkstack/common";

/** Read-only view of the registered capabilities (`coreServices.capabilities`). */
export interface CapabilityRegistryService {
  getAll(): CapabilityDefinition[];
}

export * from "./types";
export {
  namesToResources,
  resourceNamesOf,
  type ResolvedResource,
  type ResourceResolver,
} from "./resource-resolver";
export type { ResourceInheritanceEdge } from "./resource-inheritance";

export const coreServices = {
  database:
    createServiceRef<SafeDatabase<Record<string, unknown>>>({ plugin: corePlugin, id: "database" }),
  logger: createServiceRef<Logger>({ plugin: corePlugin, id: "logger" }),
  fetch: createServiceRef<Fetch>({ plugin: corePlugin, id: "fetch" }),
  auth: createServiceRef<AuthService>({ plugin: corePlugin, id: "auth" }),
  rpc: createServiceRef<RpcService>({ plugin: corePlugin, id: "rpc" }),
  /**
   * Every capability the loaded plugins registered through
   * `env.registerCapabilities` (read-only). Roles, presets and the assistant's
   * building blocks resolve against it.
   */
  capabilities: createServiceRef<CapabilityRegistryService>({ plugin: corePlugin, id: "capabilities" }),
  rpcClient: createServiceRef<RpcClient>({ plugin: corePlugin, id: "rpcClient" }),
  queueManager: createServiceRef<QueueManager>({ plugin: corePlugin, id: "queueManager" }),
  config: createServiceRef<ConfigService>({ plugin: corePlugin, id: "config" }),
  /** Typed reads/writes of the plugin's `defineSettings` definitions. */
  settings: createServiceRef<SettingsService>({ plugin: corePlugin, id: "settings" }),
  /**
   * The one secrets facade: resolve `${{ secrets.NAME }}` references and a
   * run's secret env, and read or write platform-internal credentials.
   * Provided by the secrets plugin. See {@link SecretsService}.
   */
  secrets: createServiceRef<SecretsService>({ plugin: corePlugin, id: "secrets" }),
  eventBus: createServiceRef<EventBus>({ plugin: corePlugin, id: "eventBus" }),
  signalService: createServiceRef<SignalService>({ plugin: corePlugin, id: "signalService" }),
  /**
   * Whether an object is managed by a GitOps repository. Provided by the
   * GitOps plugin; the RPC pipeline reads it to enforce a procedure's
   * `meta.gitops` lock. See {@link GitOpsLockService}.
   */
  gitopsLock: createServiceRef<GitOpsLockService>({ plugin: corePlugin, id: "gitopsLock" }),
  cacheManager: createServiceRef<CacheManager>({ plugin: corePlugin, id: "cacheManager" }),
  /**
   * Postgres advisory-lock service backed by a dedicated pooled client, so
   * session-level locks keep connection affinity across acquire/release.
   * See {@link AdvisoryLockService}.
   */
  advisoryLock: createServiceRef<AdvisoryLockService>({ plugin: corePlugin, id: "advisoryLock" }),
  /**
   * Identifies which INSTANCE this backend runs as, so plugins can namespace
   * any state they keep on shared external infrastructure (redis/BullMQ keys,
   * shared cache prefixes, consumer groups). The default instance carries the
   * empty namespace; a secondary instance (e.g. the PR-preview instance)
   * carries a non-empty slug. See {@link InstanceRuntime}.
   */
  instanceRuntime: createServiceRef<InstanceRuntime>({ plugin: corePlugin, id: "instanceRuntime" }),
  /**
   * Read-only platform facts (release version, loaded plugins) for platform
   * plugins that cannot import `@checkstack/backend`. See {@link PlatformInfo}.
   */
  platformInfo: createServiceRef<PlatformInfo>({ plugin: corePlugin, id: "platformInfo" }),
  /**
   * Generic 6-digit verification codes bound to a signed-in user: issue,
   * hashed storage, expiry, attempt limits, shared rate limits and an audit
   * trail. The caller delivers the code. See {@link VerificationService}.
   */
  verification: createServiceRef<VerificationService>({ plugin: corePlugin, id: "verification" }),
  /**
   * Cluster-wide fixed-window rate limits, counted atomically in Postgres
   * (the verification issue limits' primitive), keys namespaced per plugin.
   * See {@link RateLimiterService}.
   */
  rateLimiter: createServiceRef<RateLimiterService>({ plugin: corePlugin, id: "rateLimiter" }),
};
