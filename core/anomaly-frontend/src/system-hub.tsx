import { extensionScope } from "@checkstack/frontend-api";
import { systemFilterHref } from "@checkstack/common";
import {
  CatalogApi,
  SystemTabIds,
  defineSystemTab,
} from "@checkstack/catalog-common";
import {
  AnomalyApi,
  anomalyRoutes,
  pluginMetadata,
} from "@checkstack/anomaly-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { anomaliesIndexGate } from "./gates";

const ext = extensionScope({ plugin: pluginMetadata });

/** Every system hub contribution of the anomaly plugin. */
export const anomalySystemHubExtensions = [
  // Badge: confirmed anomalies, in red. Same query (and key) as the tab body's
  // confirmed list, so the badge costs no extra request.
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.anomalies",
    id: SystemTabIds.anomalies,
    label: "Anomalies",
    order: 50,
    emptyState: {
      title: "No confirmed anomalies",
      things: "anomalies",
      description:
        "Nothing measured on this system is clearly outside its usual range right now.",
    },
    source: {
      api: AnomalyApi,
      procedure: "getAnomalies",
      input: ({ systemId }) => ({ systemId, state: "anomaly" as const, limit: 10 }),
      options: { staleTime: 30_000 },
      state: ({ data }) => ({
        visible: (data?.length ?? 0) > 0,
        problemCount: data?.length ?? 0,
      }),
    },
    // The body's own reads beyond the source: the caller's mutes (signed-in
    // only) and the names of its environments and checks (labels); all degrade.
    optionalReads: [
      AnomalyApi.contract.listAnomalyNotificationMutes,
      CatalogApi.contract.listSystemEnvironments,
      HealthCheckApi.contract.getSystemAssociations,
    ],
    load: () =>
      import("./components/SystemAnomalyWidget").then((m) => ({
        default: m.SystemAnomalyWidget,
      })),
    globalLink: ({ systemId }) => ({
      href: systemFilterHref({ route: anomalyRoutes.routes.index, systemId }),
      label: "All anomalies",
      gate: anomaliesIndexGate,
    }),
  }),
];
