import { extensionScope, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemTabIds,
  SystemTabsSlot,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import {
  AnomalyApi,
  anomalyAccess,
  anomalyRoutes,
  pluginMetadata,
} from "@checkstack/anomaly-common";

const ext = extensionScope(pluginMetadata);


/**
 * Anomalies tab badge: confirmed anomalies, in red. Same query (and key) as
 * the tab body's confirmed list, so the badge costs no extra request.
 */
function useAnomaliesTabState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(AnomalyApi);
  const { data, isLoading } = client.getAnomalies.useQuery(
    { systemId, state: "anomaly", limit: 10 },
    { staleTime: 30_000 },
  );
  const count = data?.length ?? 0;
  return { visible: count > 0, count, problemCount: count, loading: isLoading };
}

/** Every system hub contribution of the anomaly plugin. */
export const anomalySystemHubExtensions = [
  ext.slot(SystemTabsSlot, {
    id: "system-tab.anomalies",
    load: () =>
      import("./components/SystemAnomalyWidget").then((m) => ({
        default: m.SystemAnomalyWidget,
      })),
    metadata: {
      id: SystemTabIds.anomalies,
      label: "Anomalies",
      order: 50,
      readAccess: anomalyAccess.feed.read,
      useTabState: useAnomaliesTabState,
      globalLink: () => ({
        href: resolveRoute(anomalyRoutes.routes.index),
        label: "All anomalies",
        accessRule: anomalyAccess.feed.read,
      }),
    },
  }),
];
