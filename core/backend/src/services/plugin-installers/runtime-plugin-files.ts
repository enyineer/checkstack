import type { SafeDatabase } from "@checkstack/backend-api";
import type { PluginArtifactStore } from "@checkstack/backend-api/host";
import { pluginError } from "@checkstack/common/host";
import { installBundleFromArtifacts } from "./install-from-tarball";
import { verifyAndBackfillArtifactDigest } from "./reload-verification";
import { needsRuntimeInstall, runtimePackageDir } from "./runtime-package-dir";

/** What installing a runtime plugin's files needs of its `plugins` row. */
export interface RuntimePackageRow {
  name: string;
  version: string;
  bundleId: string | null;
  isPrimary: boolean;
  installedDigest: string | null;
  /** The install-time `package.json` snapshot. */
  metadata: unknown;
}

function allowsInstallScripts(row: RuntimePackageRow): boolean {
  const metadata = row.metadata as
    | { checkstack?: { allowInstallScripts?: boolean } }
    | null
    | undefined;
  return metadata?.checkstack?.allowInstallScripts === true;
}

/** Group rows into what is installed together: a bundle, or one package. */
export function groupByBundle<T extends { name: string; bundleId: string | null }>(
  rows: readonly T[],
): T[][] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = row.bundleId ?? `package:${row.name}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()];
}

/**
 * Put the files of one plugin (all packages of its bundle) on this instance's
 * disk, unless they are there already.
 *
 * The packages of a bundle are always installed TOGETHER: they depend on each
 * other and are not published anywhere, so installing one alone asks a registry
 * for the others and fails. The tarballs come from the shared artifact store
 * and are checked against the digest pinned at install time.
 *
 * @returns whether something was installed.
 */
export async function ensureRuntimePackages({
  rows,
  runtimeDir,
  artifactStore,
  db,
}: {
  rows: readonly RuntimePackageRow[];
  runtimeDir: string;
  artifactStore: Pick<PluginArtifactStore, "fetch">;
  db: SafeDatabase<Record<string, unknown>>;
}): Promise<boolean> {
  const missing = rows.some((row) =>
    needsRuntimeInstall({
      pkgDir: runtimePackageDir({ runtimeDir, packageName: row.name }),
      version: row.version,
      digest: row.installedDigest,
    }),
  );
  if (!missing) return false;

  const packages: Array<{ tarball: Uint8Array; pluginName: string }> = [];
  for (const row of rows) {
    const artifact = await artifactStore.fetch({
      pluginName: row.name,
      version: row.version,
    });
    if (!artifact) {
      throw pluginError({
        code: "CSP713",
        message: `The stored package of plugin '${row.name}' ${row.version} is missing. Install the plugin again from its original source; its data is still there.`,
      });
    }
    await verifyAndBackfillArtifactDigest({
      db,
      pluginName: row.name,
      tarball: artifact.tarball,
      recordedDigest: row.installedDigest,
    });
    packages.push({ tarball: artifact.tarball, pluginName: row.name });
  }
  // `--ignore-scripts` is all-or-nothing for one install, so the package the
  // administrator chose to trust decides.
  const primary = rows.find((row) => row.isPrimary) ?? rows[0];
  await installBundleFromArtifacts({
    packages,
    allowInstallScripts: primary !== undefined && allowsInstallScripts(primary),
    runtimeDir,
  });
  return true;
}
