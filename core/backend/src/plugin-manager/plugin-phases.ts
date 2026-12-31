import path from "node:path";
import fs from "node:fs";
import {
  coreServices,
  type HookUnsubscribe,
  type SafeDatabase,
  type ServiceRef,
} from "@checkstack/backend-api";
import {
  assertNoContractIssues,
  validatePluginContract,
  type ContractIssue,
  type HostEventBus,
} from "@checkstack/backend-api/host";
import {
  extractErrorMessage,
  pluginErrorCodeOf,
  type PluginErrorCode,
  type PluginIdentity,
  type Hook,
} from "@checkstack/common";
import {
  isFirstPartyPackage,
  parseApiRouterKey,
  pluginError,
} from "@checkstack/common/host";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import type { AnyContractRouter } from "@orpc/contract";
import type { PoolClient } from "pg";
import { adminPool } from "../db";
import { rootLogger } from "../logger";
import type { ServiceRegistry } from "../services/service-registry";
import { ObservableContractMap } from "../services/contract-registry";
import { prepareRuntimeMigrationsFolder } from "../utils/strip-public-schema";
import { runPluginMigrations } from "../utils/run-plugin-migrations";
import type { MigrationDrift } from "../utils/migration-drift";
import { createScopedDb } from "../utils/scoped-db";
import { resolveClients } from "./plugin-clients";
import {
  buildAfterPluginsReadyContext,
  settleSubscriptions,
} from "./plugin-on-hook";
import { createUserDeletedSubscriber } from "./plugin-user-deleted";
import { withPluginLock } from "../utils/adopt-previous-plugin-data";
import {
  settlePluginData,
  type PluginDataOwner,
} from "../utils/settle-plugin-data";
import type { PendingInit } from "./types";

/**
 * The steps every plugin goes through after `register`, in order: migrate,
 * init, contract check, start. Boot runs each step for ALL plugins before the
 * next one; a runtime install or upgrade runs them for one plugin in a running
 * instance. Both call the functions here, so a plugin that installs is a plugin
 * that boots.
 */

/**
 * Wrap what a plugin's own code threw, naming the plugin and the phase. When it
 * broke a documented rule, that rule's code stays: it says more than "init
 * failed".
 */
function phaseError({
  code,
  what,
  pluginId,
  cause,
}: {
  code: PluginErrorCode;
  what: string;
  pluginId: string;
  cause: unknown;
}) {
  return pluginError({
    code: pluginErrorCodeOf(cause) ?? code,
    message: `Plugin '${pluginId}' ${what}: ${extractErrorMessage(cause)}`,
    cause,
  });
}

/** Waits between the attempts to settle a plugin's data. */
const SETTLE_RETRY_DELAYS_MS = [1000, 5000, 15_000];

/**
 * Repeat a migration pass whose `settle` step failed, on a fresh connection.
 *
 * Unlike the one-time steps of a plugin (`runUpgradeStep`), this one must not
 * be repeated in the background: the migrations that follow would create an
 * empty schema where the plugin's data belongs, or run on somebody else's
 * tables, and a later rename would pull the tables from under a running plugin.
 * So the plugin waits, and when settling keeps failing it does not migrate and
 * does not start. Its data is as it was, because every step is one transaction.
 *
 * Nothing records that settling is done: the next install can bring a new
 * clash, so it runs at every start and finds nothing to do.
 */
export async function withSettleRetry<T>({
  pluginId,
  run,
  delaysMs = SETTLE_RETRY_DELAYS_MS,
}: {
  pluginId: string;
  /** Wrap the settle step in `guard`: only its failures are repeated. */
  run: (args: {
    guard: (settle: () => Promise<void>) => Promise<void>;
  }) => Promise<T>;
  delaysMs?: readonly number[];
}): Promise<T> {
  for (let index = 0; ; index++) {
    let failedToSettle = false;
    try {
      return await run({
        guard: async (settle) => {
          try {
            await settle();
          } catch (error) {
            failedToSettle = true;
            throw error;
          }
        },
      });
    } catch (error) {
      const delayMs = delaysMs[index];
      if (!failedToSettle || delayMs === undefined) throw error;
      rootLogger.warn(
        `Plugin '${pluginId}': could not settle which data it uses, trying again in ${delayMs / 1000} s. ${extractErrorMessage(error)}`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

const migrationError = (args: { pluginId: string; cause: unknown }) =>
  phaseError({
    ...args,
    code: "CSP108",
    what: "could not migrate its database",
  });

/** The plugin's `drizzle/` folder, when it ships one. */
export function migrationsFolderOf({
  pluginPath,
}: {
  /** Empty for a plugin without a directory (a test). */
  pluginPath: string;
}): string | undefined {
  if (pluginPath === "") return undefined;
  const folder = path.join(pluginPath, "drizzle");
  return fs.existsSync(folder) ? folder : undefined;
}

/**
 * Run a plugin's Drizzle migrations into its own Postgres schema, after settling
 * which data that schema holds (see `settle-plugin-data.ts`).
 *
 * Every plugin's objects live in a dedicated schema (`plugin_<id>`). The SQL
 * files name tables unqualified, so the migration runs on ONE pinned
 * connection whose `search_path` is that schema (see `runPluginMigrations`):
 * a session-level `SET` on the pool could land on another connection than the
 * migration does. At run time `createScopedDb` sets the same search path per
 * transaction.
 *
 * Returns the warnings an administrator should see.
 */
export async function migratePlugin({
  metadata,
  packageName,
  pluginPath,
  loadedPluginIds,
  owner,
}: {
  metadata: PluginIdentity;
  packageName: string;
  pluginPath: string;
  /** Ids registered in this process: their data belongs to them. */
  loadedPluginIds: ReadonlySet<string>;
  owner?: PluginDataOwner;
}): Promise<string[]> {
  const { pluginId, previousPluginIds = [] } = metadata;
  const settle = (args: {
    client: PoolClient;
    schema: string;
    migrationsFolder: string | undefined;
  }) =>
    settlePluginData({ ...args, metadata, packageName, loadedPluginIds, owner });
  const migrationsFolder = migrationsFolderOf({ pluginPath });
  if (!migrationsFolder) {
    rootLogger.debug(`   -> No migrations found for ${pluginId} (skipping)`);
    // Its settings have an id too, and an earlier version may have had tables.
    if (previousPluginIds.length > 0) {
      try {
        await withSettleRetry({
          pluginId,
          run: ({ guard }) =>
            guard(() =>
              withPluginLock({
                pool: adminPool,
                pluginId,
                fn: (client) =>
                  settle({
                    client,
                    schema: getPluginSchemaName(pluginId),
                    migrationsFolder: undefined,
                  }),
              }),
            ),
        });
      } catch (error) {
        throw migrationError({ pluginId, cause: error });
      }
    }
    return [];
  }
  // Strip "public". schema references in a temp COPY of the folder; the
  // plugin's own files are never rewritten.
  const runtime = prepareRuntimeMigrationsFolder({ migrationsFolder });
  try {
    rootLogger.debug(
      `   -> Running migrations for ${pluginId} from ${migrationsFolder}`,
    );
    const drift = await withSettleRetry({
      pluginId,
      run: ({ guard }) =>
        runPluginMigrations({
          pool: adminPool,
          migrationsFolder: runtime.folder,
          migrationsSchema: getPluginSchemaName(pluginId),
          runtimeInstalled: owner?.kind === "installed",
          settleOwnership: (args) => guard(() => settle(args)),
        }),
    });
    const warnings = driftWarnings({ pluginId, drift });
    for (const warning of warnings) rootLogger.warn(`⚠️  ${warning}`);
    return warnings;
  } catch (error) {
    throw migrationError({ pluginId, cause: error });
  } finally {
    runtime.cleanup();
  }
}

/** The migrations of a plugin that this database will never run as shipped. */
function driftWarnings({
  pluginId,
  drift,
}: {
  pluginId: string;
  drift: MigrationDrift;
}): string[] {
  const warnings: string[] = [];
  if (drift.edited.length > 0) {
    warnings.push(
      pluginError({
        code: "CSP115",
        message: `Plugin '${pluginId}' changed migrations this database already ran (${drift.edited.join(", ")}). The change was not applied, so the plugin may expect columns that are missing. Its author must restore those files and add a new migration instead.`,
      }).message,
    );
  }
  if (drift.skipped.length > 0) {
    warnings.push(
      pluginError({
        code: "CSP115",
        message: `Plugin '${pluginId}' has migrations older than the last one this database ran (${drift.skipped.join(", ")}), so they were not applied. Its author must add them again as new migrations.`,
      }).message,
    );
  }
  return warnings;
}

/** What the phases need of the host. */
export interface PhaseHost {
  registry: ServiceRegistry;
  db: SafeDatabase<Record<string, unknown>>;
  /** Ids this instance serves: sorted plugins and core routers. */
  installedPluginIds: ReadonlySet<string>;
}

/** The object `init` and `afterPluginsReady` receive: deps, database, clients. */
async function resolveInitDeps({
  plugin,
  host,
}: {
  plugin: PendingInit;
  host: PhaseHost;
}): Promise<Record<string, unknown>> {
  const resolved: Record<string, unknown> = {};
  for (const [key, ref] of Object.entries(plugin.deps)) {
    resolved[key] = await host.registry.get(
      ref as ServiceRef<unknown>,
      plugin.metadata,
    );
  }
  if (plugin.schema) {
    resolved["database"] = createScopedDb(
      host.db,
      getPluginSchemaName(plugin.metadata.pluginId),
    );
  }
  resolved["clients"] = resolveClients({
    clients: plugin.clients,
    installedPluginIds: host.installedPluginIds,
    rpcClient: await host.registry.get(coreServices.rpcClient, plugin.metadata),
  });
  return resolved;
}

/** Run a plugin's `init`. */
export async function initPlugin({
  plugin,
  host,
}: {
  plugin: PendingInit;
  host: PhaseHost;
}): Promise<void> {
  const { pluginId } = plugin.metadata;
  try {
    const deps = await resolveInitDeps({ plugin, host });
    plugin.initResult = await plugin.init(deps);
    rootLogger.debug(`   -> Initialized ${pluginId}`);
  } catch (error) {
    throw phaseError({
      code: "CSP109",
      what: "failed to initialize",
      pluginId,
      cause: error,
    });
  }
}

/** Every contract version `pluginId` registered. */
function contractsOf({
  pluginId,
  contracts,
}: {
  pluginId: string;
  contracts: ReadonlyMap<string, AnyContractRouter>;
}): AnyContractRouter[] {
  if (contracts instanceof ObservableContractMap) {
    return contracts
      .getAllVersions()
      .filter((entry) => entry.pluginId === pluginId)
      .map((entry) => entry.contract);
  }
  return [...contracts.entries()]
    .filter(([key]) => parseApiRouterKey({ key }).pluginId === pluginId)
    .map(([, contract]) => contract);
}

/**
 * Every broken contract rule of one plugin, once each (versions share
 * procedures).
 *
 * The input-bounds rule is static, and `bun run check:input-bounds` enforces it
 * for the packages of this repository, so a production boot does not repeat it
 * for them. A plugin from anywhere else has not been through that check.
 */
export function contractIssuesOf({
  pluginId,
  packageName,
  contracts,
  registeredRuleIds,
  registeredResourceTypes,
}: {
  pluginId: string;
  packageName?: string;
  contracts: ReadonlyMap<string, AnyContractRouter>;
  registeredRuleIds: ReadonlySet<string>;
  registeredResourceTypes: ReadonlySet<string>;
}): ContractIssue[] {
  const checkedInCi =
    process.env.NODE_ENV === "production" &&
    packageName !== undefined &&
    isFirstPartyPackage({ name: packageName });
  const issues = new Map<string, ContractIssue>();
  for (const contract of contractsOf({ pluginId, contracts })) {
    for (const issue of validatePluginContract({
      pluginId,
      contract,
      registeredRuleIds,
      registeredResourceTypes,
      auditInputBounds: !checkedInCi,
    })) {
      issues.set(issue.message, issue);
    }
  }
  return [...issues.values()];
}

/** Throw when the plugin's contract breaks a rule. */
export function assertContractValid(
  args: Parameters<typeof contractIssuesOf>[0],
): void {
  assertNoContractIssues({
    pluginId: args.pluginId,
    issues: contractIssuesOf(args),
  });
}

/**
 * Run a plugin's `afterPluginsReady`, then start what it registered: its
 * user-deleted cleanups, its jobs and its workers.
 */
export async function startPlugin({
  plugin,
  host,
  eventBus,
  track,
}: {
  plugin: PendingInit;
  host: PhaseHost;
  eventBus: HostEventBus;
  /** Keeps every hook subscription, so uninstalling the plugin removes them. */
  track?: (args: { pluginId: string; unsubscribe: HookUnsubscribe }) => void;
}): Promise<void> {
  const { pluginId } = plugin.metadata;
  const trackOwn = (unsubscribe: HookUnsubscribe) =>
    track?.({ pluginId, unsubscribe });
  // A subscription that fails (a duplicate worker group) fails the plugin: its
  // listener would silently never run.
  const pending: Promise<unknown>[] = [];
  const subscribeUserDeleted = createUserDeletedSubscriber({
    pluginId,
    pending,
    handlers: plugin.userDeletedHandlers ?? [],
    eventBus,
    db: host.db,
    track: trackOwn,
  });
  subscribeUserDeleted();
  try {
    await settleSubscriptions({ pending });
  } catch (error) {
    throw phaseError({
      code: "CSP110",
      what: "could not subscribe its user cleanup",
      pluginId,
      cause: error,
    });
  }
  if (!plugin.afterPluginsReady) return;
  try {
    await plugin.afterPluginsReady(
      buildAfterPluginsReadyContext({
        resolvedDeps: await resolveInitDeps({ plugin, host }),
        initResult: plugin.initResult,
        eventBus,
        plugin: plugin.metadata,
        track: trackOwn,
        onSubscribeError: (error) =>
          rootLogger.error(`Hook subscription failed for ${pluginId}:`, error),
        pending,
      }),
    );
    // A cleanup registered from afterPluginsReady subscribes now.
    subscribeUserDeleted();
    await settleSubscriptions({ pending });
  } catch (error) {
    throw phaseError({
      code: "CSP110",
      what: "failed in afterPluginsReady",
      pluginId,
      cause: error,
    });
  }
  // A job registered from afterPluginsReady starts now.
  await plugin.jobs?.activate();
  rootLogger.debug(`   -> ${pluginId} afterPluginsReady complete`);
}

/**
 * Announce something that happened while plugins start. `emit` only queues the
 * event, for listeners a plugin subscribed through `coreServices.eventBus` in
 * `init` (`onHook` comes later), so a listener's failure never reaches this
 * call: the queue retries or logs it. What can fail here is handing the event over
 * (the queue backend is down), and that must not keep the platform or a plugin
 * from starting.
 */
export async function announce<T>({
  eventBus,
  hook,
  payload,
}: {
  eventBus: HostEventBus;
  hook: Hook<T>;
  payload: T;
}): Promise<void> {
  try {
    await eventBus.emit({ hook, payload });
  } catch (error) {
    rootLogger.error(
      `Could not announce ${hook.id}; its subscribers catch up with the next event or restart:`,
      error,
    );
  }
}
