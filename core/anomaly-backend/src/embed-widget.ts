import { z } from "zod";

import {
  AnomalyApi,
  anomalyRoutes,
  type AnomalyDto,
  pluginMetadata,
} from "@checkstack/anomaly-common";
import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { systemFilterHref } from "@checkstack/common";
import {
  chunkIds,
  defineEmbedWidget,
  type WidgetExtensionPoint,
  clipLabel,
} from "@checkstack/embed-backend-api";

/**
 * The anomaly-owned embed widgets: the confirmed, unsuppressed anomalies on a
 * set of systems. `anomaly.activeOverview` covers every system the viewer may
 * read (home surface, instance scope); `anomaly.activeSection` covers the
 * systems an entity links to. Both share one resolver and read only the
 * derived anomaly summary, never baselines or run data.
 */

/** `listAnomaliesPage` and `getAnomalyCounts` take at most this many `systemIds`. */
export const ANOMALY_SYSTEM_ID_CHUNK = 200;
/** The most anomalies listed. */
export const ANOMALIES_OVERVIEW_CAP = 50;

const overviewSchema = z.object({
  active: z.number().int().min(0),
  anomalies: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        system: z.string().min(1).max(200).optional(),
        badge: z.string().min(1).max(32).optional(),
        tone: z.enum(["neutral", "info", "success", "warning", "danger"]),
        at: z.string().min(1).max(64).optional(),
        href: z.string().min(1).max(512).optional(),
      }),
    )
    .max(ANOMALIES_OVERVIEW_CAP),
});

/** A field path such as `responseTimeMs` as a short readable label. */
function fieldLabel({ fieldPath }: { fieldPath: string }): string {
  const last = fieldPath.split(".").at(-1) ?? fieldPath;
  return last.replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ");
}

/**
 * The confirmed anomalies over `systemIds`, newest first. Set-based: per chunk
 * of 200 ids one `getAnomalyCounts` and one `listAnomaliesPage` (first page,
 * `limit` 50), merged; plus one catalog read for names.
 */
export async function resolveActiveAnomalies({
  rpcClient,
  systemIds,
  environmentId,
}: {
  /** The VIEWER's client: the anomaly feed's own read gate and system filter apply. */
  rpcClient: RpcClient;
  systemIds: readonly string[];
  /**
   * Only anomalies of this environment. The counts procedure has no environment
   * input, so `active` is then the number of matching rows read (at most 200 per
   * chunk of systems).
   */
  environmentId?: string;
}): Promise<z.infer<typeof overviewSchema>> {
  if (systemIds.length === 0) return { active: 0, anomalies: [] };
  const allowed = new Set(systemIds);
  const client = rpcClient.forPlugin(AnomalyApi);
  let active = 0;
  const rows: AnomalyDto[] = [];
  for (const chunk of chunkIds({ ids: systemIds, size: ANOMALY_SYSTEM_ID_CHUNK })) {
    const [counts, page] = await Promise.all([
      environmentId === undefined
        ? client.getAnomalyCounts({ systemIds: chunk })
        : Promise.resolve(),
      client.listAnomaliesPage({
        systemIds: chunk,
        ...(environmentId === undefined ? {} : { environmentId }),
        states: ["anomaly"],
        suppression: "active",
        limit: environmentId === undefined ? ANOMALIES_OVERVIEW_CAP : 200,
      }),
    ]);
    active += counts === undefined ? page.items.length : counts.active;
    // The procedure already narrows to `chunk`; keep only allowed ids anyway.
    rows.push(...page.items.filter((item) => allowed.has(item.systemId)));
  }
  if (rows.length === 0) return { active, anomalies: [] };
  const { systems } = await rpcClient.forPlugin(CatalogApi).listSystems();
  const names = new Map(
    systems.filter((system) => allowed.has(system.id)).map((system) => [system.id, system.name]),
  );
  rows.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  return {
    active,
    anomalies: rows.slice(0, ANOMALIES_OVERVIEW_CAP).map((row) => {
      const system = names.get(row.systemId);
      return {
        title: clipLabel({
          text: `${row.kind === "drift" ? "Drift" : "Spike"} in ${fieldLabel({ fieldPath: row.fieldPath })}`,
        }),
        ...(system ? { system } : {}),
        badge: row.kind === "drift" ? "Drift" : "Spike",
        tone: "warning" as const,
        at: new Date(row.startedAt).toISOString(),
        href: systemFilterHref({ route: anomalyRoutes.routes.index, systemId: row.systemId }),
      };
    }),
  };
}

const LAYOUT = {
  version: 1 as const,
  root: {
    type: "section" as const,
    title: "Active anomalies",
    children: [
      { type: "stat" as const, label: "Active", value: { path: "active", format: "number" as const } },
      { type: "list" as const, items: { path: "anomalies" }, maxItems: 10 },
    ],
  },
  empty: { title: "No anomalies", text: "Nothing unusual on these systems." },
};

const activeOverviewWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "activeOverview",
  surface: "home",
  scope: "instance",
  label: "Active anomalies",
  description: "The confirmed anomalies on the systems you can read.",
  appliesTo: {},
  dataSource: { procedure: "anomaly.listAnomaliesPage", inputMapping: { systemIds: "systemIds" } },
  layout: LAYOUT,
  dtoSchema: overviewSchema,
  async resolve({ context }) {
    return resolveActiveAnomalies({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
      ...(context.environmentId === undefined ? {} : { environmentId: context.environmentId }),
    });
  },
  isTruncated: (data) => data.active > data.anomalies.length,
});

const activeSectionWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "activeSection",
  surface: "entity-section",
  label: "Anomalies",
  description: "The confirmed anomalies on the linked systems.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: { procedure: "anomaly.listAnomaliesPage", inputMapping: { systemIds: "systemIds" } },
  layout: LAYOUT,
  dtoSchema: overviewSchema,
  async resolve({ context }) {
    return resolveActiveAnomalies({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
      ...(context.environmentId === undefined ? {} : { environmentId: context.environmentId }),
    });
  },
  isTruncated: (data) => data.active > data.anomalies.length,
});

/** Register the anomaly-owned embed widgets. */
export function registerAnomalyEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [activeOverviewWidget, activeSectionWidget]) ext.register(widget);
}
