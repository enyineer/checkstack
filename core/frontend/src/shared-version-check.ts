import { getInstance } from "@module-federation/runtime";
import { remoteEntryFor } from "@checkstack/frontend-api/host";
import { z } from "zod";

/**
 * Shared-dependency version check for runtime frontend plugins.
 *
 * A plugin's `mf-manifest.json` lists every shared singleton it was built
 * against with the range it requires. The host owns the singletons (React, the
 * router, the query client, the framework API); a plugin that needs a range the
 * host does not provide silently runs against the wrong version. Module
 * Federation only logs a terse console line for that, with no plugin name, so
 * we compare the manifest against the host's share scope ourselves and log what
 * an operator needs: the plugin, its package, the range it requires, the
 * version the host provides, and the version it was built with.
 *
 * Diagnostic only: it never blocks or fails a plugin load.
 */

const manifestSchema = z.object({
  shared: z
    .array(
      z.object({
        name: z.string(),
        version: z.string().optional(),
        requiredVersion: z.string().optional(),
        singleton: z.boolean().optional(),
      }),
    )
    .default([]),
});

/** One shared dependency a plugin requires, as listed in its manifest. */
export interface RemoteSharedEntry {
  name: string;
  /** The version the plugin was built (and bundled a fallback) with. */
  version?: string;
  /** The range the plugin requires of the host's copy. */
  requiredVersion?: string;
  singleton?: boolean;
}

export interface SharedMismatch {
  name: string;
  requiredVersion: string;
  /** Every version the host provides for this dependency. */
  hostVersions: string[];
  /** The version the plugin was built with. */
  builtWith?: string;
}

function parseVersion({
  version,
}: {
  version: string;
}): [number, number, number] | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(version.trim());
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

function compare({
  a,
  b,
}: {
  a: [number, number, number];
  b: [number, number, number];
}): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Whether `version` satisfies `range` for the forms a federation config
 * produces (`^`, `~`, `>=`, an exact version, `*`). Returns `undefined` when the
 * range is a form we do not judge, so an exotic range never produces a false
 * warning.
 */
export function rangeSatisfied({
  range,
  version,
}: {
  range: string;
  version: string;
}): boolean | undefined {
  const trimmed = range.trim();
  if (trimmed === "" || trimmed === "*" || trimmed === "x") return true;
  const host = parseVersion({ version });
  if (!host) return undefined;
  const operator = /^(\^|~|>=)/.exec(trimmed)?.[1] ?? "";
  const wanted = parseVersion({ version: trimmed.slice(operator.length) });
  if (!wanted) return undefined;
  if (/[\s|<>]|[^\d.xX\-+a-zA-Z]/.test(trimmed.slice(operator.length))) {
    return undefined;
  }
  const atLeast = compare({ a: host, b: wanted }) >= 0;
  switch (operator) {
    case ">=": {
      return atLeast;
    }
    case "~": {
      return atLeast && host[0] === wanted[0] && host[1] === wanted[1];
    }
    case "^": {
      if (wanted[0] > 0) return atLeast && host[0] === wanted[0];
      if (wanted[1] > 0) {
        return atLeast && host[0] === 0 && host[1] === wanted[1];
      }
      return compare({ a: host, b: wanted }) === 0;
    }
    default: {
      return compare({ a: host, b: wanted }) === 0;
    }
  }
}

/**
 * The shared singletons whose required range no host-provided version
 * satisfies. A dependency the host does not share at all is not reported: the
 * plugin bundles its own fallback for it.
 */
export function findSharedMismatches({
  remote,
  hostVersions,
}: {
  remote: readonly RemoteSharedEntry[];
  hostVersions: Readonly<Record<string, readonly string[]>>;
}): SharedMismatch[] {
  const mismatches: SharedMismatch[] = [];
  for (const entry of remote) {
    if (entry.singleton === false || !entry.requiredVersion) continue;
    const provided = hostVersions[entry.name];
    if (!provided || provided.length === 0) continue;
    const verdicts = provided.map((version) =>
      rangeSatisfied({ range: entry.requiredVersion!, version }),
    );
    if (verdicts.includes(true) || verdicts.every((v) => v === undefined)) {
      continue;
    }
    mismatches.push({
      name: entry.name,
      requiredVersion: entry.requiredVersion,
      hostVersions: [...provided],
      builtWith: entry.version,
    });
  }
  return mismatches;
}

/** One log line per mismatch naming the plugin, its package and both versions. */
export function formatSharedMismatch({
  pluginId,
  packageName,
  mismatch,
}: {
  pluginId?: string;
  packageName: string;
  mismatch: SharedMismatch;
}): string {
  const who = pluginId
    ? `Plugin "${pluginId}" (package ${packageName})`
    : `Plugin package ${packageName}`;
  const built = mismatch.builtWith
    ? `, built against ${mismatch.builtWith}`
    : "";
  return (
    `${who} requires shared dependency ${mismatch.name}@${mismatch.requiredVersion} ` +
    `but the host provides ${mismatch.hostVersions.join(", ")}${built}. ` +
    `Rebuild the plugin against this host version.`
  );
}

/** The versions the host's default share scope provides, per dependency. */
export function readHostSharedVersions(): Record<string, string[]> {
  const scope: unknown = getInstance()?.shareScopeMap?.default;
  const result: Record<string, string[]> = {};
  if (typeof scope !== "object" || scope === null) return result;
  for (const [name, versions] of Object.entries(scope)) {
    if (typeof versions === "object" && versions !== null) {
      result[name] = Object.keys(versions);
    }
  }
  return result;
}

/**
 * Log a warning per shared singleton the plugin requires in a range the host
 * does not provide. Reads the plugin's manifest and the host's share scope;
 * any failure is swallowed, because this is diagnostics only.
 */
export async function warnOnSharedVersionMismatch({
  packageName,
  pluginId,
}: {
  packageName: string;
  pluginId?: string;
}): Promise<void> {
  try {
    const response = await fetch(remoteEntryFor({ packageName }));
    if (!response.ok) return;
    const manifest = manifestSchema.safeParse(await response.json());
    if (!manifest.success) return;
    const mismatches = findSharedMismatches({
      remote: manifest.data.shared,
      hostVersions: readHostSharedVersions(),
    });
    for (const mismatch of mismatches) {
      console.warn(
        `${formatSharedMismatch({ pluginId, packageName, mismatch })}`,
      );
    }
  } catch {
    // Diagnostics only: a missing manifest or share scope must never affect loading.
  }
}
