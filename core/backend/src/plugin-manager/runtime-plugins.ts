import { realpathSync } from "node:fs";
import { coreHooks, coreServices, type BackendPlugin } from "@checkstack/backend-api";
import { clientDefinitionOf } from "@checkstack/backend-api/host";
import { hostServices } from "@checkstack/backend-api/host";
import { extractErrorMessage, pluginErrorCodeOf } from "@checkstack/common";
import { corePluginMetadata, hasBackendPart, pluginError } from "@checkstack/common/host";
import { RELEASE_VERSION } from "../generated/release-version";
import { rootLogger } from "../logger";
import {
  ensureRuntimePackages,
  groupByBundle,
  type RuntimePackageRow,
} from "../services/plugin-installers/runtime-plugin-files";
import {
  pinRuntimePackages,
  removeRuntimePackage,
  runtimePackageDir,
} from "../services/plugin-installers/runtime-package-dir";
import type { PluginInstanceStates } from "../services/plugin-instance-states";
import { importBackendModule } from "./backend-module";
import { findIncompatiblePlugins, findUnsatisfiedPlugins } from "./host-compatibility";
import { collectClientEdges } from "./plugin-clients";
import { assertIdsFree } from "./plugin-identity";
import type { PluginJobs } from "./plugin-jobs";
import {
  announce,
  assertContractValid,
  initPlugin,
  migratePlugin,
  startPlugin,
  type PhaseHost,
} from "./plugin-phases";
import {
  noBackendExportError,
  registerPlugin,
  type PluginHostState,
} from "./register-plugin";
import type { PendingInit } from "./types";

/** A row of the shared `plugins` table, for a package installed at runtime. */
export interface RuntimePluginRow extends RuntimePackageRow {
  type: string;
  metadataPluginId: string | null;
}

/** A backend module of an installed plugin, imported and ready to register. */
interface PluginModule {
  packageName: string;
  /** Real path: unique per install, so it is also where its migrations are. */
  path: string;
  backendPlugin: BackendPlugin;
}

/** What this process runs of one installed plugin (all packages of a bundle). */
export interface RunningPlugin {
  rows: readonly RuntimePluginRow[];
  /** Absent for a plugin without a backend part. */
  module?: PluginModule;
  /** What it declared, to find the plugins that depend on another one. */
  pending?: PendingInit;
}

/** What the controller needs of the plugin manager. */
export interface RuntimePluginsHost {
  state: PluginHostState;
  runtimeDir: string;
  states: PluginInstanceStates;
  /** Remove everything a plugin registered in this process. */
  teardown: (args: {
    pluginId: string;
    packageName: string;
    reason: "uninstall" | "upgrade";
  }) => Promise<void>;
  jobsOf: (args: { pluginId: string }) => PluginJobs | undefined;
  onLoaded: (args: {
    pluginId: string;
    packageName: string;
  }) => Promise<void>;
  /** A plugin that had stopped here was uninstalled: drop its schedules. */
  forgetStopped: (args: { pluginId: string }) => Promise<void>;
}

/** The rule a plugin breaks when something it needs is not installed. */
const MISSING_DEPENDENCY = "CSP112";

const primaryOf = (rows: readonly RuntimePluginRow[]): RuntimePluginRow =>
  rows.find((row) => row.isPrimary) ?? rows[0]!;

const versionOf = (rows: readonly RuntimePluginRow[]): string =>
  primaryOf(rows).version;

/** The packages and their bytes, as one comparable value. */
const installKey = (rows: readonly RuntimePluginRow[]): string =>
  rows
    .map((row) => `${row.name}@${row.version}#${row.installedDigest ?? ""}`)
    .toSorted()
    .join("|");

/** Same packages, same bytes: nothing to do. */
function sameInstall(
  a: readonly RuntimePluginRow[],
  b: readonly RuntimePluginRow[],
): boolean {
  return installKey(a) === installKey(b);
}

/**
 * The installed plugins of THIS process, and how they change while it runs.
 *
 * The shared `plugins` table says what should run; every process brings itself
 * there with {@link reconcile}. An install, an upgrade and an uninstall are the
 * same operation seen from here: the rows changed, follow them. A missed
 * broadcast therefore only delays a process, it never leaves it behind.
 *
 * An upgrade replaces the running version in place. When the new version does
 * not start, the old one is started again and keeps running.
 */
export class RuntimePlugins {
  /** By the name of the primary package. */
  private readonly running = new Map<string, RunningPlugin>();
  /** Installs that failed here, so a reconcile does not retry them forever. */
  private readonly failed = new Map<
    string,
    {
      rows: readonly RuntimePluginRow[];
      waiting: boolean;
      /** What ran here when it failed, see {@link runningInstalls}. */
      ranWith: string;
    }
  >();
  /** One change at a time: two would tear down what the other builds. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly host: RuntimePluginsHost) {}

  /** Adopt what the boot loader started. */
  adopt(plugins: readonly RunningPlugin[]): void {
    for (const plugin of plugins) {
      this.running.set(primaryOf(plugin.rows).name, plugin);
    }
  }

  /** Remember a plugin the boot loader left out. */
  noteFailed({
    rows,
    code,
  }: {
    rows: readonly RuntimePluginRow[];
    code: string | undefined;
  }): void {
    this.failed.set(primaryOf(rows).name, {
      rows,
      waiting: code === MISSING_DEPENDENCY,
      ranWith: this.runningInstalls(),
    });
  }

  /** The installed packages running here, as one comparable value. */
  private runningInstalls(): string {
    return installKey([...this.running.values()].flatMap(({ rows }) => rows));
  }

  /** The version of a package running here, if any. */
  runningVersion({ packageName }: { packageName: string }): string | undefined {
    for (const { rows } of this.running.values()) {
      const row = rows.find((candidate) => candidate.name === packageName);
      if (row) return row.version;
    }
    return undefined;
  }

  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  /**
   * Bring this process to what the shared table says.
   *
   * @param loadRows every installed package. Called once it is this change's
   *   turn, so it never acts on rows from before an install that just finished.
   * @param retry packages to try again although they failed before.
   */
  reconcile({
    loadRows,
    retry = [],
  }: {
    loadRows: () => Promise<readonly RuntimePluginRow[]>;
    retry?: readonly string[];
  }): Promise<void> {
    return this.exclusive(async () => {
      const rows = await loadRows();
      const groups = groupByBundle(rows);
      const wanted = new Set(rows.map((row) => row.name));
      // Remove first: a package that replaces another one needs its id free.
      for (const [key, plugin] of this.running) {
        if (plugin.rows.some((row) => wanted.has(row.name))) continue;
        await this.remove({ key, plugin });
      }
      for (const [key, { rows: gone }] of this.failed) {
        if (wanted.has(key)) continue;
        this.failed.delete(key);
        for (const { metadataPluginId } of gone) {
          if (metadataPluginId === null) continue;
          await this.host
            .forgetStopped({ pluginId: metadataPluginId })
            .catch((error: unknown) =>
              rootLogger.warn(
                `Could not cancel the schedules of ${key}: ${extractErrorMessage(error)}`,
              ),
            );
        }
      }
      for (const group of groups) {
        const requested = group.some((row) => retry.includes(row.name));
        const failedBefore = this.failed.get(primaryOf(group).name);
        if (
          !requested &&
          failedBefore &&
          sameInstall(failedBefore.rows, group)
        ) {
          continue;
        }
        await this.follow({ rows: group }).catch(() => {
          // Recorded as this instance's state; the others go on.
        });
      }
      await this.startWaiting();
      await this.host.states.retain({ pluginNames: [...wanted] });
    });
  }

  /**
   * Install or upgrade one plugin in this process and record the outcome.
   * Throws when it does not start; the version that ran before runs again.
   *
   * @param commit makes it official (saves the shared rows). It runs before any
   *   other change in this process, so nothing can take the new version for one
   *   that should not be here. Until then no other instance runs it, so a
   *   failure undoes everything it did.
   */
  apply({
    rows,
    commit,
  }: {
    rows: readonly RuntimePluginRow[];
    commit: () => Promise<void>;
  }): Promise<void> {
    return this.exclusive(async () => {
      await this.follow({ rows, committed: false });
      await commit();
      await this.startWaiting();
    });
  }

  /**
   * Try again the plugins that lacked something, if other plugins run here now
   * than when they failed. An attempt installs and imports the plugin, and an
   * imported module is never freed, so it must not repeat with every heartbeat.
   */
  private async startWaiting(): Promise<void> {
    // Collected first: following a plugin changes the map.
    const waiting = [...this.failed.values()].filter((entry) => entry.waiting);
    for (const { rows, ranWith } of waiting) {
      if (ranWith === this.runningInstalls()) continue;
      await this.follow({ rows }).catch(() => {});
    }
  }

  /** {@link apply} without the queue, for callers that hold it. */
  private async follow({
    rows,
    committed = true,
  }: {
    rows: readonly RuntimePluginRow[];
    /** The shared table already names these packages: other instances run them. */
    committed?: boolean;
  }): Promise<void> {
    const key = primaryOf(rows).name;
    const previous = this.previousOf({ rows });
    if (previous && sameInstall(previous.plugin.rows, rows)) {
      await this.record({ rows, status: "running" });
      return;
    }
    try {
      const warnings = await this.replace({ rows, previous, committed });
      this.failed.delete(key);
      await this.record({ rows, status: "running", warnings });
    } catch (error) {
      this.noteFailed({ rows, code: pluginErrorCodeOf(error) });
      rootLogger.error(`❌ ${extractErrorMessage(error)}`, error);
      await this.record({
        rows,
        status: "failed",
        error,
        warnings: [],
        runningVersion:
          previous && this.running.has(previous.key)
            ? versionOf(previous.plugin.rows)
            : undefined,
      });
      throw error;
    }
  }

  /** The running plugin these packages replace: one that shares a package. */
  private previousOf({
    rows,
  }: {
    rows: readonly RuntimePluginRow[];
  }): { key: string; plugin: RunningPlugin } | undefined {
    const names = new Set(rows.map((row) => row.name));
    for (const [key, plugin] of this.running) {
      if (plugin.rows.some((row) => names.has(row.name))) return { key, plugin };
    }
    return undefined;
  }

  private async record({
    rows,
    status,
    error,
    runningVersion,
    warnings,
  }: {
    rows: readonly RuntimePluginRow[];
    status: "running" | "failed";
    error?: unknown;
    runningVersion?: string;
    warnings?: string[];
  }): Promise<void> {
    for (const row of rows) {
      await this.host.states.set({
        pluginName: row.name,
        status,
        version: row.version,
        digest: row.installedDigest,
        runningVersion,
        code: pluginErrorCodeOf(error) ?? null,
        error: error === undefined ? null : extractErrorMessage(error),
        ...(warnings === undefined ? {} : { warnings }),
      });
    }
  }

  /** Unload a plugin that is no longer installed, and delete its files here. */
  private async remove({
    key,
    plugin,
  }: {
    key: string;
    plugin: RunningPlugin;
  }): Promise<void> {
    rootLogger.info(`🔄 Unloading plugin ${key}...`);
    await this.stop({ plugin, reason: "uninstall" });
    this.running.delete(key);
    for (const row of plugin.rows) {
      try {
        removeRuntimePackage({
          runtimeDir: this.host.runtimeDir,
          packageName: row.name,
        });
      } catch (error) {
        rootLogger.warn(
          `Could not remove the files of ${row.name}: ${extractErrorMessage(error)}`,
        );
      }
    }
    rootLogger.info(`✅ Plugin unloaded: ${key}`);
  }

  private async stop({
    plugin,
    reason,
  }: {
    plugin: RunningPlugin;
    reason: "uninstall" | "upgrade";
  }): Promise<void> {
    const { module } = plugin;
    if (!module) return;
    await this.host.teardown({
      pluginId: module.backendPlugin.metadata.pluginId,
      packageName: module.packageName,
      reason,
    });
  }

  /**
   * The switch. Everything that can fail without touching the running version
   * happens first: compatibility, the files, the import, the id.
   */
  private async replace({
    rows,
    previous,
    committed,
  }: {
    rows: readonly RuntimePluginRow[];
    previous: { key: string; plugin: RunningPlugin } | undefined;
    committed: boolean;
  }): Promise<string[]> {
    const [incompatible] = findIncompatiblePlugins({
      rows: rows.map((row) => ({ ...row, isUninstallable: true })),
      hostVersion: RELEASE_VERSION,
    });
    if (incompatible) {
      throw pluginError({
        code: incompatible.code ?? "CSP707",
        message: incompatible.message,
      });
    }

    const { runtimeDir, state } = this.host;
    const pin = pinRuntimePackages({
      runtimeDir,
      packageNames: (previous?.plugin.rows ?? []).map((row) => row.name),
    });
    try {
      await ensureRuntimePackages({
        rows,
        runtimeDir,
        db: state.db,
        artifactStore: await state.registry.get(
          hostServices.pluginArtifactStore,
          corePluginMetadata,
        ),
      });
      const next: RunningPlugin = {
        rows,
        module: await this.importModule({ rows }),
      };
      this.assertIdentity({ next, previous: previous?.plugin });

      // The plugins that use the running version hold its objects: they are
      // stopped with it and started again on the new one.
      const dependents = previous
        ? this.dependentsOf({ plugin: previous.plugin })
        : [];
      const schedules = previous ? this.schedulesOf({ plugin: previous.plugin }) : [];
      for (const { plugin } of dependents.toReversed()) {
        await this.stop({ plugin, reason: "upgrade" });
      }
      if (previous) {
        await this.stop({ plugin: previous.plugin, reason: "upgrade" });
        this.running.delete(previous.key);
      }

      let warnings: string[];
      try {
        warnings = await this.start({ plugin: next });
      } catch (error) {
        const attempted = this.schedulesOf({ plugin: next });
        await this.stop({
          plugin: next,
          // Nobody runs a first install that failed, so nothing waits for it.
          reason: previous || committed ? "upgrade" : "uninstall",
        });
        try {
          if (previous) {
            await this.rollBack({ previous, next, committed, pin, cause: error });
            if (!committed) {
              await this.cancelDroppedSchedules({
                plugin: previous.plugin,
                schedules: attempted,
              });
            }
          }
        } finally {
          // Without the old version they fail too, and wait for a working one.
          for (const { key, plugin } of dependents) {
            await this.restart({ key, plugin });
          }
        }
        if (!previous) throw error;
        throw pluginError({
          code: "CSP714",
          message:
            `Plugin '${primaryOf(rows).name}' ${versionOf(rows)} did not start: ${extractErrorMessage(error)} ` +
            `Version ${versionOf(previous.plugin.rows)} is running again and its data is unchanged, except for database migrations the new version already ran.`,
          cause: error,
        });
      }
      this.running.set(primaryOf(rows).name, next);
      await this.cancelDroppedSchedules({ plugin: next, schedules });
      for (const { key, plugin } of dependents) {
        await this.restart({ key, plugin });
      }
      return warnings;
    } catch (error) {
      this.dropFiles({ rows, keep: previous?.plugin.rows ?? [], pin });
      throw error;
    } finally {
      pin.release();
    }
  }

  /** Remove the files of a version that did not start, and link the old ones. */
  private dropFiles({
    rows,
    keep,
    pin,
  }: {
    rows: readonly RuntimePluginRow[];
    keep: readonly RuntimePluginRow[];
    pin: { restore: () => void };
  }): void {
    const kept = new Set(keep.map((row) => row.name));
    try {
      pin.restore();
      for (const row of rows) {
        if (kept.has(row.name)) continue;
        removeRuntimePackage({
          runtimeDir: this.host.runtimeDir,
          packageName: row.name,
        });
      }
    } catch (error) {
      rootLogger.warn(
        `Could not clean up the files of ${primaryOf(rows).name}: ${extractErrorMessage(error)}`,
      );
    }
  }

  private async importModule({
    rows,
  }: {
    rows: readonly RuntimePluginRow[];
  }): Promise<PluginModule | undefined> {
    const row = rows.find((candidate) => hasBackendPart({ type: candidate.type }));
    if (!row) return undefined;
    const pkgDir = runtimePackageDir({
      runtimeDir: this.host.runtimeDir,
      packageName: row.name,
    });
    const { path, module } = await importInstalledModule({
      name: row.name,
      pkgDir,
      type: row.type,
    });
    if (!module || typeof module.register !== "function") {
      throw noBackendExportError({
        backendPlugin: undefined,
        pluginName: row.name,
        pluginPath: pkgDir,
      });
    }
    return { packageName: row.name, path, backendPlugin: module };
  }

  /** The id is free, and an upgrade keeps it: it names the plugin's data. */
  private assertIdentity({
    next,
    previous,
  }: {
    next: RunningPlugin;
    previous: RunningPlugin | undefined;
  }): void {
    if (!next.module) return;
    const { packageName, backendPlugin } = next.module;
    const { pluginId, previousPluginIds = [] } = backendPlugin.metadata;
    const before = previous?.module?.backendPlugin.metadata.pluginId;
    if (
      before !== undefined &&
      before !== pluginId &&
      !previousPluginIds.includes(before)
    ) {
      throw pluginError({
        code: "CSP107",
        message:
          `Plugin '${packageName}' ${versionOf(next.rows)} changes its plugin id from '${before}' to '${pluginId}'. The id names its settings and its database schema, so the new version would start empty. ` +
          `Keep '${before}', or list it in previousPluginIds so the platform moves the data.`,
      });
    }
    const siblings = [
      ...next.rows.map((row) => row.name),
      ...(previous?.rows ?? []).map((row) => row.name),
    ];
    // An id a running plugin had before is taken as well: its old data may still
    // be there, waiting for an administrator to choose.
    const installed = [...this.running.values()].flatMap(({ module }) => {
      if (!module) return [];
      const { packageName: name, backendPlugin: running } = module;
      const { pluginId: id, previousPluginIds: former = [] } = running.metadata;
      return [id, ...former].map((taken) => ({ packageName: name, pluginId: taken }));
    });
    assertIdsFree({ pluginId, previousPluginIds, packageName, siblings, installed });
  }

  /** Register, migrate, initialize, check and start one plugin. */
  private async start({ plugin }: { plugin: RunningPlugin }): Promise<string[]> {
    const { module } = plugin;
    if (!module) return [];
    const { state, states } = this.host;
    const { backendPlugin, packageName } = module;
    const { pluginId } = backendPlugin.metadata;
    rootLogger.info(`🔌 Loading plugin at runtime: ${packageName}`);
    const eventBus = await state.registry.get(
      hostServices.eventBus,
      corePluginMetadata,
    );
    await eventBus.emitLocal({
      hook: coreHooks.pluginInstalling,
      payload: { packageName },
    });
    // Uninstall tears down and deletes by this id, not the package name.
    await this.host.onLoaded({ pluginId, packageName });

    const providedBy = new Map<string, string>();
    const pending = await registerPlugin({
      backendPlugin,
      pluginPath: module.path,
      pluginName: packageName,
      runtimeInstalled: true,
      pendingInits: [],
      providedBy,
      deps: state,
      queueManager: await state.registry.get(
        coreServices.queueManager,
        corePluginMetadata,
      ),
    });
    plugin.pending = pending;
    if (!pending) return [];

    const installedPluginIds = new Set(state.pluginMetadataRegistry.keys());
    // The same checks the boot runs before it migrates anything.
    const [unsatisfied] = findUnsatisfiedPlugins({
      pendingInits: [pending],
      providedBy,
      isServiceAvailable: (ref) => state.registry.has(ref),
      loadedPluginIds: installedPluginIds,
      skipped: [],
    });
    if (unsatisfied) throw unsatisfied.error;
    collectClientEdges({
      plugins: [{ pluginId, clients: pending.clients }],
      knownPluginIds: installedPluginIds,
    });

    const warnings = await migratePlugin({
      metadata: backendPlugin.metadata,
      packageName,
      pluginPath: module.path,
      loadedPluginIds: installedPluginIds,
      owner: { kind: "installed" },
    });
    const host: PhaseHost = {
      registry: state.registry,
      db: state.db,
      installedPluginIds,
    };
    await initPlugin({ plugin: pending, host });
    assertContractValid({
      pluginId,
      packageName,
      contracts: state.pluginContractRegistry,
      registeredRuleIds: new Set(state.registeredAccessRules.map((r) => r.id)),
      registeredResourceTypes: state.registeredResourceTypes,
    });
    await pending.jobs?.activate();
    await startPlugin({
      plugin: pending,
      host,
      eventBus,
      track: state.trackHookSubscription,
    });
    await announce({
      eventBus,
      hook: coreHooks.pluginInitialized,
      payload: { pluginId },
    });
    rootLogger.info(
      `✅ Plugin loaded at runtime: ${packageName} (instance ${states.instanceId})`,
    );
    return [...warnings, ...this.unofferedWarnings({ pluginId })];
  }

  /** Contributions of the plugin that no installed plugin receives. */
  private unofferedWarnings({ pluginId }: { pluginId: string }): string[] {
    return this.host.state.extensionPointManager
      .listUnoffered()
      .filter(({ contributors }) => contributors.includes(pluginId))
      .map(
        ({ id }) =>
          pluginError({
            code: "CSP205",
            message: `Plugin '${pluginId}' contributes to extension point '${id}', but no installed plugin offers it, so the contribution has no effect. Install the plugin that owns '${id}', or check the id.`,
          }).message,
      );
  }

  /** Start the version that ran before, after its successor failed. */
  private async rollBack({
    previous,
    next,
    committed,
    pin,
    cause,
  }: {
    previous: { key: string; plugin: RunningPlugin };
    next: RunningPlugin;
    committed: boolean;
    pin: { restore: () => void };
    cause: unknown;
  }): Promise<void> {
    const { rows } = next;
    const name = primaryOf(rows).name;
    const idOf = ({ module }: RunningPlugin) =>
      module?.backendPlugin.metadata.pluginId;
    const newId = idOf(next);
    const renamed = newId !== undefined && newId !== idOf(previous.plugin);
    if (renamed && committed) {
      // The data has moved to the new id, and the other instances work on it.
      // The old version would start empty, or pull the data from under them.
      throw pluginError({
        code: "CSP714",
        message:
          `Plugin '${name}' ${versionOf(rows)} did not start: ${extractErrorMessage(cause)} ` +
          `It has a new plugin id ('${newId}') and its data was moved there, so version ${versionOf(previous.plugin.rows)} cannot run anymore. ` +
          `The plugin is not running on this instance; its data is kept. Restart the instance, or install a version that works.`,
        cause,
      });
    }
    rootLogger.warn(
      `↩️  ${name} ${versionOf(rows)} did not start; going back to ${versionOf(previous.plugin.rows)}`,
    );
    pin.restore();
    // What the new version did under its new id comes back the way it went: as a
    // rename. That covers the tables, the settings and what roles were granted.
    const plugin = renamed
      ? withPreviousId({ plugin: previous.plugin, pluginId: newId })
      : previous.plugin;
    try {
      await this.start({ plugin });
      this.running.set(previous.key, plugin);
    } catch (error) {
      await this.stop({ plugin, reason: "upgrade" });
      throw pluginError({
        code: "CSP714",
        message:
          `Plugin '${name}' ${versionOf(rows)} did not start: ${extractErrorMessage(cause)} ` +
          `Version ${versionOf(previous.plugin.rows)} could not be started again either: ${extractErrorMessage(error)} ` +
          `The plugin is not running on this instance; its data is kept. Restart the instance, or install a version that works.`,
        cause: error,
      });
    }
  }

  /** Start a dependent again; its failure is its own, not the upgrade's. */
  private async restart({
    key,
    plugin,
  }: {
    key: string;
    plugin: RunningPlugin;
  }): Promise<void> {
    try {
      const warnings = await this.start({ plugin });
      this.running.set(key, plugin);
      await this.record({ rows: plugin.rows, status: "running", warnings });
    } catch (error) {
      await this.stop({ plugin, reason: "upgrade" });
      this.running.delete(key);
      this.noteFailed({ rows: plugin.rows, code: pluginErrorCodeOf(error) });
      rootLogger.error(`❌ ${extractErrorMessage(error)}`, error);
      await this.record({ rows: plugin.rows, status: "failed", error, warnings: [] });
    }
  }

  /**
   * The running installed plugins that use `plugin`, in the order to start
   * them: they consume one of its services, call it, or contribute to a point
   * it offers.
   */
  private dependentsOf({
    plugin,
  }: {
    plugin: RunningPlugin;
  }): Array<{ key: string; plugin: RunningPlugin }> {
    const ids = new Set<string>();
    const first = plugin.module?.backendPlugin.metadata.pluginId;
    if (first === undefined) return [];
    ids.add(first);
    const found: Array<{ key: string; plugin: RunningPlugin }> = [];
    const { registry, extensionPointManager } = this.host.state;
    const points = extensionPointManager.list();
    let changed = true;
    while (changed) {
      changed = false;
      for (const [key, candidate] of this.running) {
        const id = candidate.module?.backendPlugin.metadata.pluginId;
        if (id === undefined || ids.has(id)) continue;
        const uses =
          Object.values(candidate.pending?.deps ?? {}).some((ref) =>
            ids.has(registry.ownerOf(ref) ?? ""),
          ) ||
          Object.values(candidate.pending?.clients ?? {}).some((entry) =>
            ids.has(clientDefinitionOf(entry).pluginId),
          ) ||
          points.some(
            (point) =>
              point.owner !== undefined &&
              ids.has(point.owner) &&
              point.contributors.some(({ pluginId }) => pluginId === id),
          );
        if (!uses) continue;
        ids.add(id);
        found.push({ key, plugin: candidate });
        changed = true;
      }
    }
    return found;
  }

  private schedulesOf({ plugin }: { plugin: RunningPlugin }) {
    const pluginId = plugin.module?.backendPlugin.metadata.pluginId;
    return pluginId === undefined
      ? []
      : (this.host.jobsOf({ pluginId })?.describe() ?? []);
  }

  /** Cancel the recurring jobs the old version had and the new one does not. */
  private async cancelDroppedSchedules({
    plugin,
    schedules,
  }: {
    plugin: RunningPlugin;
    schedules: ReturnType<PluginJobs["describe"]>;
  }): Promise<void> {
    const pluginId = plugin.module?.backendPlugin.metadata.pluginId;
    if (pluginId === undefined) return;
    const jobs = this.host.jobsOf({ pluginId });
    const claimed = new Set(
      this.schedulesOf({ plugin }).flatMap(({ queue, jobs: own }) =>
        own.map(({ jobId }) => `${queue}\u0000${jobId}`),
      ),
    );
    const dropped = schedules
      .map((entry) => ({
        ...entry,
        jobs: entry.jobs.filter(
          ({ jobId }) => !claimed.has(`${entry.queue}\u0000${jobId}`),
        ),
      }))
      .filter((entry) => entry.jobs.length > 0);
    try {
      await jobs?.cancelSchedules({ queues: dropped });
    } catch (error) {
      rootLogger.warn(
        `Could not cancel schedules ${pluginId} no longer uses: ${extractErrorMessage(error)}`,
      );
    }
  }
}

/** The same plugin, also known by `pluginId`. */
function withPreviousId({
  plugin,
  pluginId,
}: {
  plugin: RunningPlugin;
  pluginId: string;
}): RunningPlugin {
  if (!plugin.module) return plugin;
  const { backendPlugin } = plugin.module;
  const { metadata } = backendPlugin;
  return {
    ...plugin,
    module: {
      ...plugin.module,
      backendPlugin: {
        ...backendPlugin,
        metadata: {
          ...metadata,
          previousPluginIds: [...(metadata.previousPluginIds ?? []), pluginId],
        },
      },
    },
  };
}

/** Import an installed package's backend module by its real path. */
async function importInstalledModule({
  name,
  pkgDir,
  type,
}: {
  name: string;
  pkgDir: string;
  type: string;
}): Promise<{ path: string; module: BackendPlugin | undefined }> {
  const path = realpathSync(pkgDir);
  try {
    const imported = await importBackendModule({
      name,
      path,
      type,
      runtimeInstalled: true,
    });
    return { path, module: imported.default };
  } catch (error) {
    throw pluginError({
      code: pluginErrorCodeOf(error) ?? "CSP102",
      message: `The backend of plugin '${name}' could not be loaded: ${extractErrorMessage(error)} Run \`bun run doctor\` in the plugin, pack it again and install the new package.`,
      cause: error,
    });
  }
}
