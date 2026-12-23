import { type ServiceRef } from "@checkstack/backend-api";
import { clientDefinitionOf, isOptionalClient } from "@checkstack/backend-api/host";
import { parseQualifiedId, type PluginErrorCode } from "@checkstack/common";
import { pluginError, type PluginRuleError } from "@checkstack/common/host";
import { checkHostEngines } from "../services/compatibility-checker";

import type { PendingInit } from "./types";

/** The part of a `plugins` row the boot-time compatibility pass reads. */
export interface PluginRowForCompatibility {
  name: string;
  isUninstallable: boolean;
  bundleId: string | null;
  /** The install-time `package.json` snapshot (`InstallPackageMetadata`). */
  metadata: unknown;
}

/** An installed plugin this instance runs without, and why. */
export interface SkippedPlugin {
  /** npm package name (the `plugins` row). */
  name: string;
  /** The plugin id, when it is known (declared at pack time, or registered). */
  pluginId?: string;
  message: string;
  /** The boot rule it breaks, when it is one. */
  code?: PluginErrorCode;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function checkstackBlock({ metadata }: { metadata: unknown }): {
  engines?: string;
  apiVersion?: number;
  pluginId?: string;
} {
  const block = isRecord(metadata) ? metadata.checkstack : undefined;
  if (!isRecord(block)) return {};
  return {
    engines: typeof block.engines === "string" ? block.engines : undefined,
    apiVersion:
      typeof block.apiVersion === "number" ? block.apiVersion : undefined,
    pluginId: typeof block.pluginId === "string" ? block.pluginId : undefined,
  };
}

/**
 * The runtime-installed plugins whose `checkstack.engines` excludes this host.
 * Pure, and run on the rows BEFORE anything is imported, registered, sorted or
 * migrated: an incompatible plugin must never reach `runPluginMigrations`,
 * because migrations are forward-only and a migrated database cannot be
 * un-migrated.
 *
 * - Bundled plugins (`isUninstallable: false`) ship with the host and are
 *   always compatible.
 * - A row without `engines` (installed before the field existed) keeps
 *   loading; the install path is where the field is required.
 * - The packages of one bundle load together, so one incompatible package
 *   takes its siblings with it.
 */
export function findIncompatiblePlugins({
  rows,
  hostVersion,
}: {
  rows: readonly PluginRowForCompatibility[];
  hostVersion: string;
}): SkippedPlugin[] {
  const incompatible = new Map<string, SkippedPlugin>();
  for (const row of rows) {
    if (!row.isUninstallable) continue;
    const block = checkstackBlock({ metadata: row.metadata });
    const issue = checkHostEngines({
      pkg: { name: row.name, checkstack: { engines: block.engines, apiVersion: block.apiVersion } },
      hostVersion,
      requireEngines: false,
    });
    if (issue) {
      incompatible.set(row.name, {
        name: row.name,
        pluginId: block.pluginId,
        message: `${issue.message} It was not loaded and none of its migrations ran.`,
        code: issue.code,
      });
    }
  }

  const brokenBundles = new Map<string, string>();
  for (const row of rows) {
    if (row.bundleId && incompatible.has(row.name)) {
      brokenBundles.set(row.bundleId, row.name);
    }
  }
  for (const row of rows) {
    if (!row.bundleId || incompatible.has(row.name)) continue;
    const culprit = brokenBundles.get(row.bundleId);
    if (!culprit) continue;
    incompatible.set(row.name, {
      name: row.name,
      pluginId: checkstackBlock({ metadata: row.metadata }).pluginId,
      message: `Plugin '${row.name}' was not loaded because its bundle sibling '${culprit}' is incompatible with this platform (${hostVersion}). None of its migrations ran.`,
      code: incompatible.get(culprit)?.code,
    });
  }
  return [...incompatible.values()];
}

/** A registered plugin that cannot run because something it needs is missing. */
export interface UnsatisfiedPlugin {
  pluginId: string;
  error: PluginRuleError;
}

/**
 * The INSTALLED plugins that need (a service they consume, or a required
 * client) something no loaded plugin offers: because its plugin was left out,
 * directly or through another one, or was never installed.
 *
 * Only installed plugins are considered. The plugins built into the platform
 * never depend on an installed one, and what is missing there is a broken
 * platform, which the sort and `init` report.
 */
export function findUnsatisfiedPlugins({
  pendingInits,
  providedBy,
  isServiceAvailable,
  loadedPluginIds,
  skipped,
}: {
  pendingInits: ReadonlyArray<
    Pick<PendingInit, "metadata" | "deps" | "clients" | "runtimeInstalled">
  >;
  providedBy: ReadonlyMap<string, string>;
  /** Whether a service is registered right now. */
  isServiceAvailable: (ref: ServiceRef<unknown>) => boolean;
  /** Every plugin id this instance serves, core routers included. */
  loadedPluginIds: ReadonlySet<string>;
  /** The plugins left out so far, to say WHY something is missing. */
  skipped: readonly SkippedPlugin[];
}): UnsatisfiedPlugin[] {
  const skippedIds = new Set(
    skipped.flatMap((plugin) => (plugin.pluginId ? [plugin.pluginId] : [])),
  );
  const discarded = new Map<string, string>();
  const isGone = (pluginId: string) =>
    discarded.has(pluginId) || !loadedPluginIds.has(pluginId);
  const why = (pluginId: string) =>
    skippedIds.has(pluginId) || discarded.has(pluginId)
      ? `plugin '${pluginId}', which was not loaded either`
      : `plugin '${pluginId}', which is not installed`;

  const missingOf = (
    plugin: (typeof pendingInits)[number],
  ): string | undefined => {
    for (const ref of Object.values(plugin.deps)) {
      const provider = providedBy.get(ref.id);
      if (provider !== undefined) {
        if (isGone(provider)) {
          return `the service '${ref.id}' of ${why(provider)}`;
        }
        continue;
      }
      if (isServiceAvailable(ref)) continue;
      // A loaded plugin may provide the service from its own `init`, which has
      // not run yet; only the plugin the id names can tell.
      const named = parseQualifiedId({ id: ref.id })?.pluginId;
      if (named === undefined) return `the service '${ref.id}', which nothing provides`;
      if (isGone(named)) return `the service '${ref.id}' of ${why(named)}`;
    }
    for (const [name, entry] of Object.entries(plugin.clients ?? {})) {
      const provider = clientDefinitionOf(entry).pluginId;
      if (!isOptionalClient(entry) && isGone(provider)) {
        return `the client '${name}' of ${why(provider)}`;
      }
    }
    return undefined;
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (const plugin of pendingInits) {
      const { pluginId } = plugin.metadata;
      if (!plugin.runtimeInstalled || discarded.has(pluginId)) continue;
      const missing = missingOf(plugin);
      if (missing === undefined) continue;
      discarded.set(pluginId, missing);
      changed = true;
    }
  }
  return [...discarded].map(([pluginId, missing]) => ({
    pluginId,
    error: pluginError({
      code: "CSP112",
      message: `Plugin '${pluginId}' was not loaded: it needs ${missing}. Install or repair that plugin first.`,
    }),
  }));
}
