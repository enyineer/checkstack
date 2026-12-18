import {
  clientDefinitionOf,
  isOptionalClient,
  type ServiceRef,
} from "@checkstack/backend-api";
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

/** A runtime plugin the host refuses to load, and why. */
export interface IncompatiblePlugin {
  /** npm package name (the `plugins` row). */
  name: string;
  /** The plugin id the package declared at pack time, when it did. */
  pluginId?: string;
  message: string;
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
}): IncompatiblePlugin[] {
  const incompatible = new Map<string, IncompatiblePlugin>();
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
    });
  }
  return [...incompatible.values()];
}

/** A registered plugin that cannot run because something it needs was skipped. */
export interface UnsatisfiedPlugin {
  pluginId: string;
  message: string;
}

/**
 * The registered plugins that depend (a service they consume, or a required
 * client) on a plugin that was skipped, directly or through another discarded
 * plugin. They are dropped from the load set too, so none of them is migrated
 * or initialized into a half-wired platform.
 *
 * @param missingPluginIds ids of the skipped plugins (from their manifests).
 * @param isServiceAvailable whether a service no plugin registered exists
 *   (a core service); a service a plugin provides is available only while that
 *   plugin stays.
 */
export function findUnsatisfiedPlugins({
  pendingInits,
  providedBy,
  isServiceAvailable,
  missingPluginIds,
}: {
  pendingInits: ReadonlyArray<
    Pick<PendingInit, "metadata" | "deps" | "clients">
  >;
  providedBy: ReadonlyMap<string, string>;
  isServiceAvailable: (ref: ServiceRef<unknown>) => boolean;
  missingPluginIds: ReadonlySet<string>;
}): UnsatisfiedPlugin[] {
  const discarded = new Map<string, string>();
  const unavailable = (id: string) => missingPluginIds.has(id) || discarded.has(id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of pendingInits) {
      const pluginId = p.metadata.pluginId;
      if (discarded.has(pluginId)) continue;
      let reason: string | undefined;
      for (const ref of Object.values(p.deps)) {
        const provider = providedBy.get(ref.id);
        const missing = provider
          ? unavailable(provider)
          : !isServiceAvailable(ref);
        if (missing) {
          reason = `it needs the service '${ref.id}'${provider ? `, provided by the skipped plugin '${provider}'` : ", which no loaded plugin provides"}`;
          break;
        }
      }
      if (!reason) {
        for (const [name, entry] of Object.entries(p.clients ?? {})) {
          const provider = clientDefinitionOf(entry).pluginId;
          if (!isOptionalClient(entry) && unavailable(provider)) {
            reason = `it needs the client '${name}' of the skipped plugin '${provider}'`;
            break;
          }
        }
      }
      if (reason) {
        discarded.set(pluginId, reason);
        changed = true;
      }
    }
  }
  return [...discarded].map(([pluginId, reason]) => ({
    pluginId,
    message: `Plugin '${pluginId}' was not loaded because ${reason}, and that plugin is incompatible with this platform. None of its migrations ran.`,
  }));
}
