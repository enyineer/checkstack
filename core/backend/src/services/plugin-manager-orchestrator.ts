import { randomUUID } from "node:crypto";
import path from "node:path";
import { coreHooks, coreServices, type SafeDatabase, type FetchedTarball } from "@checkstack/backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import {
  countLabel,
  extractErrorMessage,
  pluginErrorCodeOf,
  type PluginSource,
  unknownName,
} from "@checkstack/common";
import {
  corePluginMetadata,
  hasBackendPart,
  isFirstPartyPackage,
} from "@checkstack/common/host";
import {
  installPreviewSchema,
  pluginTitle,
  uninstallPreviewSchema,
  type InstallChange,
  type InstallPreview,
  type PluginInstanceState,
  type UninstallPreview,
} from "@checkstack/pluginmanager-common";
import { inArray, sql } from "drizzle-orm";
import semver from "semver";
import { RELEASE_VERSION } from "../generated/release-version";
import { rootLogger } from "../logger";
import type { PluginManager } from "../plugin-manager";
import {
  findIdOwner,
  isBuiltinPluginId,
  takenIdError,
} from "../plugin-manager/plugin-identity";
import { uninstallDataTargets } from "../plugin-manager/plugin-teardown";
import type { RuntimePluginRow } from "../plugin-manager/runtime-plugins";
import { pluginConfigs, plugins } from "../schema";
import {
  checkCompatibility,
  loadCheckstackPackageVersions,
  type HostCompatibilityIssue,
} from "./compatibility-checker";
import { resolveBundle } from "./plugin-bundle-resolver";
import type { PluginEventRecorder } from "./plugin-event-recorder";
import { hasFrontendRemote } from "./frontend-lifecycle-signals";
import { computeSha256Hex } from "./plugin-installers/integrity";
import { hostPackages } from "./plugin-installers/host-packages";
import { PluginInstallError } from "./plugin-installers/plugin-install-error";
import type { ServiceRegistry } from "./service-registry";

/**
 * Installing, upgrading and removing plugins, seen from the instance that
 * handles the administrator's request.
 *
 * The order of an install is what makes it safe and its answer honest:
 *
 * 1. check everything that can be checked without running the plugin;
 * 2. store the package, so every instance can get it;
 * 3. start it HERE, then save the shared rows. If it does not start, undo and
 *    say why: no row was touched, so no other instance noticed anything;
 * 4. tell the other instances;
 * 5. wait for them, and report how each one fared.
 */

type Db = SafeDatabase<Record<string, unknown>>;
type PluginRow = typeof plugins.$inferSelect;

/** One install or uninstall at a time, across all instances. */
const LIFECYCLE_LOCK = "core.plugin-lifecycle";

/** How long to wait for the other instances to follow. */
const FOLLOW_TIMEOUT_MS = 60_000;
const FOLLOW_POLL_MS = 500;

async function withLifecycleLock<T>({
  registry,
  run,
}: {
  registry: ServiceRegistry;
  run: () => Promise<T>;
}): Promise<T> {
  const locks = await registry.get(coreServices.advisoryLock, corePluginMetadata);
  const handle = await locks.tryAcquire(LIFECYCLE_LOCK);
  if (!handle) {
    throw new PluginInstallError(
      "CONFLICT",
      "Another plugin is being installed or removed right now. Wait until it is done and try again.",
    );
  }
  try {
    return await run();
  } finally {
    await handle.release();
  }
}

/** The plugin id a row's package uses: what it registered, else what it declares. */
function pluginIdOf(row: Pick<PluginRow, "metadataPluginId" | "metadata">): string | undefined {
  const declared = (row.metadata as { checkstack?: { pluginId?: unknown } } | null)
    ?.checkstack?.pluginId;
  return row.metadataPluginId ?? (typeof declared === "string" ? declared : undefined);
}

/**
 * The installed packages an install replaces: the ones with the same names and
 * the rest of their bundles.
 */
function replacedRows({
  rows,
  names,
}: {
  rows: readonly PluginRow[];
  names: ReadonlySet<string>;
}): PluginRow[] {
  const bundles = new Set(
    rows.flatMap((row) =>
      names.has(row.name) && row.bundleId ? [row.bundleId] : [],
    ),
  );
  return rows.filter(
    (row) =>
      row.isUninstallable &&
      (names.has(row.name) || (row.bundleId !== null && bundles.has(row.bundleId))),
  );
}

/**
 * What stands against installing these packages: versions, and names or plugin
 * ids that belong to somebody else.
 */
function findIssues({
  packages,
  rows,
  replaced,
  workspaceRoot,
  runtimeDir,
}: {
  packages: readonly FetchedTarball[];
  rows: readonly PluginRow[];
  replaced: readonly PluginRow[];
  workspaceRoot: string;
  runtimeDir: string;
}): HostCompatibilityIssue[] {
  const manifests = packages.map((pkg) => pkg.packageJson);
  const replacedNames = new Set(replaced.map((row) => row.name));
  const others = rows.filter((row) => !replacedNames.has(row.name));
  const issues = checkCompatibility({
    packages: manifests,
    loadedVersions: loadCheckstackPackageVersions({ workspaceRoot, runtimeDir }),
    hostVersion: RELEASE_VERSION,
    installedPackageNames: others.map((row) => row.name),
  });
  const siblings = manifests.map((manifest) => manifest.name);
  const taken = ({
    name,
    message,
    owner,
  }: {
    name: string;
    message: string;
    /** The installed package that has the id; absent for a built-in plugin. */
    owner?: string;
  }) =>
    issues.push({
      pluginName: name,
      kind: "plugin-id-taken",
      code: "CSP106",
      dependency: name,
      declared: name,
      ...(owner === undefined ? {} : { actual: owner }),
      message,
    });
  for (const { name, checkstack } of manifests) {
    const builtIn = rows.some((row) => row.name === name && !row.isUninstallable);
    if (builtIn || hostPackages().has(name)) {
      taken({
        name,
        message: `The package name '${name}' belongs to the platform. Rename the package.`,
      });
      continue;
    }
    const { pluginId } = checkstack;
    if (pluginId === undefined) continue;
    const owner = findIdOwner({
      pluginId,
      packageName: name,
      siblings,
      installed: others
        .filter((row) => row.isUninstallable)
        .map((row) => ({ packageName: row.name, pluginId: pluginIdOf(row) })),
    });
    if (owner) {
      taken({
        name,
        message: takenIdError({ packageName: name, owner }).message,
        owner: owner.packageName,
      });
    }
  }
  return issues;
}

/** What an install does to the version that is there. Pure. */
export function installChangeOf({
  installed,
  incoming,
}: {
  installed: string | undefined;
  incoming: string;
}): InstallChange {
  if (installed === undefined) return "install";
  if (installed === incoming) return "reinstall";
  const comparable =
    semver.valid(installed) !== null && semver.valid(incoming) !== null;
  return comparable && semver.lt(incoming, installed) ? "downgrade" : "upgrade";
}

const versionOf = (rows: readonly PluginRow[]): string | undefined =>
  (rows.find((row) => row.isPrimary) ?? rows[0])?.version;

/**
 * The display name of every package in `names`, for the people who read a
 * preview. A package gets the title of a loaded plugin only when that plugin is
 * its own: one that claims somebody else's id is named after its package.
 */
export function titlesOf({
  names,
  rows,
  incoming = [],
  pluginManager,
}: {
  names: readonly string[];
  /** The packages that are here now. */
  rows: readonly PluginRow[];
  /** The packages about to be installed. */
  incoming?: ReadonlyArray<{ name: string; pluginId: string | undefined }>;
  pluginManager: Pick<PluginManager, "getPluginTitles">;
}): Record<string, string> {
  // A plugin without a title is reported under its id, which is not a name.
  const titles = Object.fromEntries(
    [...pluginManager.getPluginTitles()].filter(([id, title]) => id !== title),
  );
  const titleOf = (name: string): string => {
    const row = rows.find((candidate) => candidate.name === name);
    const pluginId = row
      ? pluginIdOf(row)
      : incoming.find((candidate) => candidate.name === name)?.pluginId;
    const isImpostor =
      row?.isUninstallable !== false &&
      pluginId !== undefined &&
      isBuiltinPluginId({ pluginId });
    if (isImpostor) return pluginTitle({ packageName: name, titles: {} });
    return pluginTitle({
      packageName: name,
      declaredPluginId: pluginId,
      titles: row || isFirstPartyPackage({ name }) ? titles : {},
    });
  };
  return Object.fromEntries(names.map((name) => [name, titleOf(name)]));
}

export async function previewInstallOriginator({
  source,
  registry,
  pluginManager,
  db,
  workspaceRoot,
  runtimeDir,
}: {
  source: PluginSource;
  registry: ServiceRegistry;
  pluginManager: Pick<PluginManager, "getPluginTitles">;
  db: Db;
  workspaceRoot: string;
  runtimeDir: string;
}): Promise<InstallPreview> {
  const installerRegistry = await registry.get(
    hostServices.pluginInstallerRegistry,
    corePluginMetadata,
  );
  const { primary, packages } = await resolveBundle({ source, installerRegistry });
  const rows = await db.select().from(plugins);
  const replaced = replacedRows({
    rows,
    names: new Set(packages.map((pkg) => pkg.packageJson.name)),
  });
  const installedVersion = versionOf(replaced);
  const compatibilityIssues = findIssues({
    packages,
    rows,
    replaced,
    workspaceRoot,
    runtimeDir,
  });
  return installPreviewSchema.parse({
    titles: titlesOf({
      names: [
        ...packages.map((pkg) => pkg.packageJson.name),
        ...compatibilityIssues.flatMap(({ kind, dependency, actual }) => {
          if (kind === "plugin-id-taken") return actual ? [actual] : [];
          if (kind === "remote-name-collision") return actual?.split(", ") ?? [];
          return kind === "missing-dependency" ? [dependency] : [];
        }),
      ],
      rows,
      incoming: packages.map(({ packageJson: { name, checkstack } }) => ({
        name,
        pluginId: checkstack.pluginId,
      })),
      pluginManager,
    }),
    change: installChangeOf({
      installed: installedVersion,
      incoming: primary.packageJson.version,
    }),
    installedVersion,
    primary: primary.packageJson,
    packages: packages.map((pkg) => pkg.packageJson),
    compatibilityIssues,
    totalSizeBytes: packages.reduce((sum, pkg) => sum + pkg.tarball.byteLength, 0),
    hasInstallScripts: packages.some(
      (pkg) => pkg.packageJson.checkstack.allowInstallScripts === true,
    ),
  } satisfies InstallPreview);
}

export interface InstallResult {
  /** Every running instance runs this version. */
  success: boolean;
  bundleId: string | null;
  installedPackages: string[];
  change: InstallChange;
  version: string;
  previousVersion?: string;
  instances: PluginInstanceState[];
  pendingInstances: number;
}

export async function installOriginator(args: {
  source: PluginSource;
  pluginManager: PluginManager;
  db: Db;
  registry: ServiceRegistry;
  workspaceRoot: string;
  runtimeDir: string;
  eventRecorder: PluginEventRecorder;
  userId?: string;
}): Promise<InstallResult> {
  return withLifecycleLock({
    registry: args.registry,
    run: () => installLocked(args),
  });
}

async function installLocked({
  source,
  pluginManager,
  db,
  registry,
  workspaceRoot,
  runtimeDir,
  eventRecorder,
  userId,
}: Parameters<typeof installOriginator>[0]): Promise<InstallResult> {
  const installerRegistry = await registry.get(
    hostServices.pluginInstallerRegistry,
    corePluginMetadata,
  );
  let pluginName: string | undefined;
  let bundleId: string | null = null;
  /** Run one step, recorded as started, then succeeded or failed. */
  const step = async <T>({
    phase,
    run,
  }: {
    phase: "validate" | "persist" | "in-process-load" | "broadcast";
    run: () => Promise<T>;
  }): Promise<T> => {
    const record = (status: "started" | "succeeded" | "failed", error?: string) =>
      eventRecorder.record({
        pluginName,
        bundleId,
        action: "install",
        phase,
        status,
        source,
        error,
        userId,
      });
    await record("started");
    try {
      const result = await run();
      await record("succeeded");
      return result;
    } catch (error) {
      await record("failed", extractErrorMessage(error));
      throw error;
    }
  };

  // 1. Fetch and check again: the preview is non-binding.
  const { primary, packages, replaced } = await step({
    phase: "validate",
    run: async () => {
      const resolved = await resolveBundle({ source, installerRegistry });
      pluginName = resolved.primary.packageJson.name;
      const rows = await db.select().from(plugins);
      const replacedPackages = replacedRows({
        rows,
        names: new Set(resolved.packages.map((pkg) => pkg.packageJson.name)),
      });
      const issues = findIssues({
        packages: resolved.packages,
        rows,
        replaced: replacedPackages,
        workspaceRoot,
        runtimeDir,
      });
      const [first] = issues;
      if (first) {
        throw new PluginInstallError(
          "COMPATIBILITY_FAILED",
          `This plugin cannot be installed on this platform:\n${issues.map((issue) => issue.message).join("\n")}`,
          { issues },
          { code: first.code },
        );
      }
      return { ...resolved, replaced: replacedPackages };
    },
  });

  // One bundle, one id. A single package writes a real NULL.
  bundleId = packages.length > 1 ? randomUUID() : null;
  const newRows = packages.map((pkg) => ({
    ...rowFor({ pkg, runtimeDir, source, bundleId }),
    isPrimary: pkg.packageJson.name === primary.packageJson.name,
  }));
  const names = newRows.map((row) => row.name);

  // 2. Every instance restores the plugin from here.
  const undoArtifacts = await step({
    phase: "persist",
    run: () => storeArtifacts({ registry, packages, replaced, bundleId }),
  });

  // 3. The real test: does it start?
  let committed = false;
  try {
    await step({
      phase: "in-process-load",
      run: () =>
        pluginManager.tryRuntimePlugin({
          rows: newRows,
          commit: async () => {
            await saveRows({ db, newRows, replaced });
            committed = true;
          },
        }),
    });
  } catch (error) {
    // Once the shared rows name the new packages, every instance restores
    // from their artifacts: those must stay.
    if (!committed) await undoArtifacts();
    throw new PluginInstallError(
      "VALIDATION_FAILED",
      withoutCode(extractErrorMessage(error)),
      undefined,
      { code: pluginErrorCodeOf(error) ?? "CSP109", cause: error },
    );
  }

  // 4. It runs here, so its rows were saved: every instance should run it now.
  await step({
    phase: "broadcast",
    run: () =>
      pluginManager.broadcastPluginChange({
        packageNames: names,
        change: "install",
      }),
  });

  // 5. The others follow. Browsers are told last, so none asks an instance for
  // files it does not have yet.
  const { instances, pending } = await waitForInstances({
    pluginManager,
    isSettled: (states) =>
      newRows.every((row) =>
        states.some(
          (state) =>
            state.pluginName === row.name &&
            state.version === row.version &&
            state.digest === row.installedDigest,
        ),
      ),
    pluginName: primary.packageJson.name,
  });
  await announce({ registry, rows: newRows });
  if (pending === 0) await dropOldArtifacts({ registry, newRows, replaced });

  return {
    success:
      pending === 0 && instances.every(({ status }) => status === "running"),
    bundleId,
    installedPackages: names,
    change: installChangeOf({
      installed: versionOf(replaced),
      incoming: primary.packageJson.version,
    }),
    version: primary.packageJson.version,
    previousVersion: versionOf(replaced),
    instances,
    pendingInstances: pending,
  };
}

/** A message whose code the wrapping error will add again. */
function withoutCode(message: string): string {
  return message.replace(/ \[CSP\d{3}\]$/, "");
}

type NewRow = RuntimePluginRow & {
  path: string;
  source: PluginSource;
};

function rowFor({
  pkg,
  runtimeDir,
  source,
  bundleId,
}: {
  pkg: FetchedTarball;
  runtimeDir: string;
  source: PluginSource;
  bundleId: string | null;
}): Omit<NewRow, "isPrimary"> {
  const { name, version, checkstack } = pkg.packageJson;
  return {
    name,
    version,
    type: checkstack.type,
    path: path.join(runtimeDir, "node_modules", name),
    metadata: pkg.packageJson,
    source,
    bundleId,
    installedDigest: computeSha256Hex(pkg.tarball),
    metadataPluginId: hasBackendPart({ type: checkstack.type })
      ? (checkstack.pluginId ?? null)
      : null,
  };
}

/**
 * Store the packages. Returns how to undo it: the artifact of a version that is
 * installed now is put back as it was (a rebuilt package can carry the same
 * version), everything new is deleted.
 */
async function storeArtifacts({
  registry,
  packages,
  replaced,
  bundleId,
}: {
  registry: ServiceRegistry;
  packages: readonly FetchedTarball[];
  replaced: readonly PluginRow[];
  bundleId: string | null;
}): Promise<() => Promise<void>> {
  const store = await registry.get(hostServices.pluginArtifactStore, corePluginMetadata);
  const undo: Array<() => Promise<void>> = [];
  for (const { packageJson, tarball } of packages) {
    const { name: pluginName, version } = packageJson;
    const installed = replaced.find(
      (row) => row.name === pluginName && row.version === version,
    );
    const before = installed && (await store.fetch({ pluginName, version }));
    if (before) {
      undo.push(async () => {
        await store.store({
          pluginName,
          version,
          bundleId: installed.bundleId,
          tarball: before.tarball,
        });
      });
    } else {
      const keep = replaced.find((row) => row.name === pluginName)?.version;
      undo.push(() => store.delete({ pluginName, exceptVersion: keep }));
    }
    await store.store({ pluginName, version, bundleId, tarball });
  }
  return async () => {
    for (const run of undo) {
      try {
        await run();
      } catch (error) {
        rootLogger.warn(
          `Could not undo storing a plugin package: ${extractErrorMessage(error)}`,
        );
      }
    }
  };
}

/** After an upgrade only the version that runs is worth its space. */
async function dropOldArtifacts({
  registry,
  newRows,
  replaced,
}: {
  registry: ServiceRegistry;
  newRows: readonly NewRow[];
  replaced: readonly PluginRow[];
}): Promise<void> {
  const store = await registry.get(hostServices.pluginArtifactStore, corePluginMetadata);
  const current = new Map(newRows.map((row) => [row.name, row.version]));
  for (const { name } of replaced) {
    await store.delete({ pluginName: name, exceptVersion: current.get(name) });
  }
}

/** Switch the shared rows to the new packages, all or nothing. */
async function saveRows({
  db,
  newRows,
  replaced,
}: {
  db: Db;
  newRows: readonly NewRow[];
  replaced: readonly PluginRow[];
}): Promise<void> {
  const names = new Set(newRows.map((row) => row.name));
  const gone = replaced.filter((row) => !names.has(row.name));
  await db.transaction(async (tx) => {
    // A package the new version no longer has.
    if (gone.length > 0) {
      await tx.delete(plugins).where(
        inArray(
          plugins.name,
          gone.map((row) => row.name),
        ),
      );
    }
    for (const row of newRows) {
      const values = { ...row, enabled: true, isUninstallable: true };
      await tx
        .insert(plugins)
        .values(values)
        .onConflictDoUpdate({ target: [plugins.name], set: values });
    }
  });
}

type InstanceRecord = Awaited<
  ReturnType<NonNullable<ReturnType<PluginManager["getInstanceStates"]>>["list"]>
>[number];

/**
 * Wait until every running instance has followed, and collect how each fared.
 * An instance that takes longer is not waited for forever: it follows on its
 * own, and the Plugins page shows when it did.
 */
async function waitForInstances({
  pluginManager,
  pluginName,
  isSettled,
}: {
  pluginManager: PluginManager;
  pluginName: string;
  /** Whether one instance's records show that it is done. */
  isSettled: (states: readonly InstanceRecord[]) => boolean;
}): Promise<{
  instances: PluginInstanceState[];
  pending: number;
  /** The host names of the instances that did not get there in time. */
  pendingServers: string[];
}> {
  const states = pluginManager.getInstanceStates();
  if (!states) return { instances: [], pending: 0, pendingServers: [] };
  const deadline = Date.now() + FOLLOW_TIMEOUT_MS;
  for (;;) {
    const records = await states.list();
    const live = await states.liveInstances();
    const open = live.filter(
      (id) => !isSettled(records.filter((record) => record.instanceId === id)),
    );
    if (open.length === 0 || Date.now() >= deadline) {
      const done = new Set(live.filter((id) => !open.includes(id)));
      return {
        pending: open.length,
        pendingServers: open.map(
          (id) =>
            records.find((record) => record.instanceId === id)?.hostname ?? unknownName({ thing: "server" }),
        ),
        instances: records
          .filter(
            (record) =>
              record.pluginName === pluginName && done.has(record.instanceId),
          )
          .map((record) => toInstanceState(record)),
      };
    }
    await new Promise((resolve) => setTimeout(resolve, FOLLOW_POLL_MS));
  }
}

/** An instance's record as the API returns it. */
export function toInstanceState(record: InstanceRecord): PluginInstanceState {
  const { instanceId, hostname, status, version, runningVersion, code, error, warnings } =
    record;
  return {
    instanceId,
    hostname,
    status,
    version,
    runningVersion,
    code,
    error,
    warnings,
  };
}

/** Tell the open browsers (and whoever else listens) once, for the cluster. */
async function announce({
  registry,
  rows,
}: {
  registry: ServiceRegistry;
  rows: readonly NewRow[];
}): Promise<void> {
  const eventBus = await registry.get(hostServices.eventBus, corePluginMetadata);
  for (const row of rows) {
    const frontend = hasFrontendRemote({ row: { ...row, isUninstallable: true } });
    if (!hasBackendPart({ type: row.type }) && !frontend) continue;
    await eventBus.emit({
      hook: coreHooks.pluginInstalled,
      payload: {
        packageName: row.name,
        version: row.version,
        hasFrontendRemote: frontend,
      },
    });
  }
}

/** The packages an uninstall of `pluginName` removes, and all installed ones. */
async function uninstallScope({
  pluginName,
  db,
}: {
  pluginName: string;
  db: Db;
}): Promise<{ target: PluginRow; rows: PluginRow[]; installed: PluginRow[] }> {
  const all = await db.select().from(plugins);
  const target = all.find((row) => row.name === pluginName);
  if (!target) {
    throw new PluginInstallError(
      "NOT_FOUND",
      `Plugin '${pluginName}' is not installed. Reload the Plugins page to see what is.`,
      undefined,
      { code: "CSP716" },
    );
  }
  if (!target.isUninstallable) {
    throw new PluginInstallError(
      "FORBIDDEN",
      `Plugin '${pluginName}' is part of the platform and cannot be uninstalled.`,
      undefined,
      { code: "CSP715" },
    );
  }
  const installed = all.filter((row) => row.isUninstallable);
  return {
    target,
    installed,
    rows: target.bundleId
      ? installed.filter((row) => row.bundleId === target.bundleId)
      : [target],
  };
}

const dependenciesOf = (row: PluginRow): Record<string, string> =>
  (row.metadata as { dependencies?: Record<string, string> } | null)
    ?.dependencies ?? {};

/** What deleting the data of `rows` removes, given everything installed. */
function dataTargets({
  rows,
  installed,
}: {
  rows: readonly PluginRow[];
  installed: readonly PluginRow[];
}): ReturnType<typeof uninstallDataTargets> {
  const names = new Set(rows.map((row) => row.name));
  const identified = (list: readonly PluginRow[]) =>
    list.map((row) => ({ ...row, metadataPluginId: pluginIdOf(row) ?? null }));
  return uninstallDataTargets({
    rows: identified(rows),
    remaining: identified(installed.filter((row) => !names.has(row.name))),
  });
}

export async function previewUninstallOriginator({
  pluginName,
  pluginManager,
  db,
}: {
  pluginName: string;
  pluginManager: Pick<PluginManager, "getPluginTitles">;
  db: Db;
}): Promise<UninstallPreview> {
  const { target, rows, installed } = await uninstallScope({ pluginName, db });
  const { configOwners, schemasToDrop, schemasKept } = dataTargets({ rows, installed });
  const [configs] =
    configOwners.length > 0
      ? await db
          .select({ count: sql<string>`count(*)` })
          .from(pluginConfigs)
          .where(inArray(pluginConfigs.pluginId, configOwners))
      : [];
  const siblings = rows.map((row) => row.name);
  // Everything a cascading uninstall would take with it, directly or not.
  const dependents = withDependents({ rows, installed })
    .map((row) => row.name)
    .filter((name) => !siblings.includes(name));
  return uninstallPreviewSchema.parse({
    pluginName: target.name,
    titles: titlesOf({
      names: [
        ...siblings,
        ...dependents,
        ...schemasKept.flatMap(({ ownedBy }) => (ownedBy ? [ownedBy] : [])),
      ],
      rows: installed,
      pluginManager,
    }),
    siblings,
    dependents,
    schemasToDrop,
    schemasKept,
    pluginConfigCount: Number(configs?.count ?? 0),
  } satisfies UninstallPreview);
}

export interface UninstallResult {
  /** The plugin is gone from the shared table; a failure throws instead. */
  success: true;
  uninstalledPackages: string[];
  schemasKept: string[];
}

export async function uninstallOriginator(args: {
  pluginName: string;
  deleteSchema: boolean;
  deleteConfigs: boolean;
  cascade: boolean;
  pluginManager: PluginManager;
  db: Db;
  registry: ServiceRegistry;
  eventRecorder: PluginEventRecorder;
  userId?: string;
}): Promise<UninstallResult> {
  return withLifecycleLock({
    registry: args.registry,
    run: () => uninstallLocked(args),
  });
}

/** `rows` plus everything that depends on them, directly or not. */
function withDependents({
  rows,
  installed,
}: {
  rows: readonly PluginRow[];
  installed: readonly PluginRow[];
}): PluginRow[] {
  const result = [...rows];
  for (const current of result) {
    for (const row of installed) {
      if (result.includes(row)) continue;
      const sameBundle = row.bundleId !== null && row.bundleId === current.bundleId;
      if (sameBundle || current.name in dependenciesOf(row)) result.push(row);
    }
  }
  return result;
}

async function uninstallLocked({
  pluginName,
  deleteSchema,
  deleteConfigs,
  cascade,
  pluginManager,
  db,
  registry,
  eventRecorder,
  userId,
}: Parameters<typeof uninstallOriginator>[0]): Promise<UninstallResult> {
  const scope = await uninstallScope({ pluginName, db });
  const rows = cascade
    ? withDependents({ rows: scope.rows, installed: scope.installed })
    : scope.rows;
  const names = rows.map((row) => row.name);
  const targets = dataTargets({ rows, installed: scope.installed });

  const step = async ({
    phase,
    run,
  }: {
    phase: "broadcast" | "destructive-cleanup";
    run: () => Promise<void>;
  }) => {
    const record = (status: "started" | "succeeded" | "failed", error?: string) =>
      eventRecorder.record({
        pluginName,
        bundleId: scope.target.bundleId,
        action: "uninstall",
        phase,
        status,
        error,
        userId,
      });
    await record("started");
    try {
      await run();
      await record("succeeded");
    } catch (error) {
      await record("failed", extractErrorMessage(error));
      throw error;
    }
  };

  // 1. Every instance unloads it. The rows stay until the data is gone, marked
  // as not to be loaded: when this process dies half way, a restarted instance
  // does not bring the plugin back, and the uninstall can be repeated.
  await step({
    phase: "broadcast",
    run: async () => {
      await db
        .update(plugins)
        .set({ enabled: false })
        .where(inArray(plugins.name, names));
      await pluginManager.syncRuntimePlugins();
      await pluginManager.broadcastPluginChange({
        packageNames: names,
        change: "uninstall",
      });
      const { pending, pendingServers } = await waitForInstances({
        pluginManager,
        pluginName,
        isSettled: (states) =>
          !states.some((state) => names.includes(state.pluginName)),
      });
      // Its data must not go while an instance still runs it.
      if (pending > 0) {
        throw new PluginInstallError(
          "CONFLICT",
          `The plugin is switched off, but ${countLabel({ count: pending, singular: "server" })} did not unload it in time: ${pendingServers.join(", ")}. Nothing was deleted. Uninstall it again in a moment.`,
          undefined,
          { code: "CSP720" },
        );
      }
    },
  });

  // 2. Nobody uses it anymore: remove what belongs to it.
  await step({
    phase: "destructive-cleanup",
    run: async () => {
      if (targets.unresolved.length > 0) {
        rootLogger.warn(
          `No plugin id was recorded for ${targets.unresolved.join(", ")} (the package never loaded), so its database schema and settings cannot be located and are kept.`,
        );
      }
      if (deleteSchema) {
        for (const schema of targets.schemasToDrop) {
          // column, and `sql.identifier` quotes them.
          await db.execute(
            sql`DROP SCHEMA IF EXISTS ${sql.identifier(schema)} CASCADE`,
          );
          rootLogger.info(`   -> Dropped schema: ${schema}`);
        }
      }
      if (deleteConfigs && targets.configOwners.length > 0) {
        await db
          .delete(pluginConfigs)
          .where(inArray(pluginConfigs.pluginId, targets.configOwners));
      }
      const store = await registry.get(
        hostServices.pluginArtifactStore,
        corePluginMetadata,
      );
      for (const name of names) await store.delete({ pluginName: name });
      await db.delete(plugins).where(inArray(plugins.name, names));
    },
  });

  const eventBus = await registry.get(hostServices.eventBus, corePluginMetadata);
  for (const row of rows) {
    const pluginId = pluginIdOf(row);
    await eventBus.emit({
      hook: coreHooks.pluginDeregistered,
      payload: {
        packageName: row.name,
        // Only the id's owner may have its rules and grants cleaned up.
        metadataPluginId:
          hasBackendPart({ type: row.type }) &&
          pluginId !== undefined &&
          targets.pluginIds.includes(pluginId)
            ? pluginId
            : undefined,
        hasFrontendRemote: hasFrontendRemote({ row }),
      },
    });
  }
  return {
    success: true,
    uninstalledPackages: names,
    schemasKept: targets.schemasKept.map(({ schema }) => schema),
  };
}
