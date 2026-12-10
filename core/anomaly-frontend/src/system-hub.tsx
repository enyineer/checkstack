import { extensionScope } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemTabIds, defineSystemTab } from "@checkstack/catalog-common";
import {
  AnomalyApi,
  anomalyAccess,
  anomalyRoutes,
  pluginMetadata,
} from "@checkstack/anomaly-common";

const ext = extensionScope(pluginMetadata);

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
    source: {
      api: AnomalyApi,
      procedure: "getAnomalies",
      input: ({ systemId }) => ({ systemId, state: "anomaly" as const, limit: 10 }),
      options: { staleTime: 30_000 },
      state: ({ data }) => ({
        count: data?.length ?? 0,
        problemCount: data?.length ?? 0,
      }),
    },
    load: () =>
      import("./components/SystemAnomalyWidget").then((m) => ({
        default: m.SystemAnomalyWidget,
      })),
    globalLink: () => ({
      href: resolveRoute(anomalyRoutes.routes.index),
      label: "All anomalies",
      accessRule: anomalyAccess.feed.read,
    }),
  }),
];
