import type { SafeDatabase } from "@checkstack/backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import { extractErrorMessage, pluginErrorCodeOf } from "@checkstack/common";
import { corePluginMetadata } from "@checkstack/common/host";
import { eq } from "drizzle-orm";
import { rootLogger } from "../logger";
import { plugins } from "../schema";
import {
  ensureRuntimePackages,
  groupByBundle,
} from "../services/plugin-installers/runtime-plugin-files";
import type { ServiceRegistry } from "../services/service-registry";
import type { SkippedPlugin } from "./host-compatibility";

/**
 * Put every runtime-installed plugin on this instance's disk before it is
 * imported. A fresh replica, or a container started from a new image, has none
 * of them: they are restored from the shared artifact store.
 *
 * @returns the packages that could not be restored; the caller leaves them out.
 */
export async function bootstrapRuntimePlugins({
  db,
  registry,
  runtimeDir,
  skipNames,
}: {
  db: SafeDatabase<Record<string, unknown>>;
  registry: ServiceRegistry;
  /** Absent in a process that installs no plugins (tests). */
  runtimeDir: string | undefined;
  /** Rows refused already: nothing of them is fetched or installed. */
  skipNames: ReadonlySet<string>;
}): Promise<SkippedPlugin[]> {
  if (!runtimeDir || !registry.has(hostServices.pluginArtifactStore)) {
    rootLogger.debug("   -> Skipping runtime plugin bootstrap (not configured)");
    return [];
  }
  const artifactStore = await registry.get(
    hostServices.pluginArtifactStore,
    corePluginMetadata,
  );
  const rows = await db
    .select()
    .from(plugins)
    .where(eq(plugins.isUninstallable, true));

  const failed: SkippedPlugin[] = [];
  for (const group of groupByBundle(rows)) {
    if (group.some((row) => skipNames.has(row.name))) continue;
    const names = group.map((row) => row.name).join(", ");
    try {
      const installed = await ensureRuntimePackages({
        rows: group,
        runtimeDir,
        artifactStore,
        db,
      });
      rootLogger.debug(
        `   -> ${names}: ${installed ? "restored from the artifact store" : "already present"}`,
      );
    } catch (error) {
      failed.push(
        ...group.map((row) => ({
          name: row.name,
          pluginId: row.metadataPluginId ?? undefined,
          message: extractErrorMessage(error),
          code: pluginErrorCodeOf(error),
        })),
      );
    }
  }
  return failed;
}
