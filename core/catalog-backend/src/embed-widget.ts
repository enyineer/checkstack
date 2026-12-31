import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi, pluginMetadata } from "@checkstack/catalog-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
  clipLabel,
} from "@checkstack/embed-backend-api";

/**
 * The catalog-owned "My systems" home widget.
 *
 * "My systems" (plan v2, decision 14) is the systems linked to components owned
 * by the viewer's groups, intersected with what the viewer can read in
 * Checkstack. The host resolves the viewer's systems and passes them as
 * `context.systemIds`; this widget renders their names, and the envelope's
 * `hiddenCount` carries the "+N hidden" count for the linked-but-unreadable
 * ones. A documented, tested query, not prose.
 */

const mySystemsSchema = z.object({
  systems: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        subtitle: z.string().min(1).max(200).optional(),
      }),
    )
    .max(50),
});

async function resolveMySystems(
  rpcClient: RpcClient,
  systemIds: readonly string[],
): Promise<z.infer<typeof mySystemsSchema>> {
  if (systemIds.length === 0) return { systems: [] };
  const wanted = new Set(systemIds);
  const { systems } = await rpcClient.forPlugin(CatalogApi).listSystems();
  return {
    systems: systems
      .filter((system) => wanted.has(system.id))
      .slice(0, 50)
      .map((system) => ({
        title: system.name,
        ...(system.description ? { subtitle: clipLabel({ text: system.description }) } : {}),
      })),
  };
}

const mySystemsWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "mySystems",
  surface: "home",
  label: "My systems",
  description: "The systems linked to components your groups own, that you can read.",
  appliesTo: {},
  dataSource: { procedure: "catalog.listSystems", inputMapping: { systemIds: "systemIds" } },
  layout: {
    version: 1,
    root: {
      type: "stack",
      children: [
        { type: "icon", name: "server", accent: "brand" },
        { type: "list", items: { path: "systems" }, maxItems: 10 },
      ],
    },
    empty: {
      title: "No systems yet",
      text: "Link a component to a Checkstack system to see it here.",
    },
  },
  dtoSchema: mySystemsSchema,
  async resolve({ context }) {
    return resolveMySystems(context.userClient, context.systemIds);
  },
});

/** Register the catalog-owned embed widget. */
export function registerCatalogEmbedWidgets(ext: WidgetExtensionPoint): void {
  ext.register(mySystemsWidget);
}
