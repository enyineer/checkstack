import { hostServices } from "@checkstack/backend-api/host";
import { corePluginMetadata } from "@checkstack/common/host";
import { z } from "zod";
import type { ReadPackageMigrations } from "../../utils/displaced-plugin-data";
import type { ServiceRegistry } from "../service-registry";
import { readTarEntries } from "./tarball-utils";

const journalSchema = z.object({
  entries: z.array(z.object({ when: z.number() })),
});

/**
 * Reads which migrations an installed package ships, from its stored package:
 * the package itself may not be on this instance's disk. Empty when it has none
 * or is not stored anymore.
 */
export function createPackageMigrationsReader({
  registry,
}: {
  registry: ServiceRegistry;
}): ReadPackageMigrations {
  return async ({ packageName, version }) => {
    if (!registry.has(hostServices.pluginArtifactStore)) return [];
    const store = await registry.get(
      hostServices.pluginArtifactStore,
      corePluginMetadata,
    );
    const artifact = await store.fetch({ pluginName: packageName, version });
    if (!artifact) return [];
    const entries = await readTarEntries(artifact.tarball);
    const journal = entries.find(
      (entry) => entry.path === "package/drizzle/meta/_journal.json",
    );
    if (!journal) return [];
    const parsed = journalSchema.safeParse(
      JSON.parse(new TextDecoder().decode(journal.bytes)),
    );
    return parsed.success ? parsed.data.entries.map(({ when }) => when) : [];
  };
}
