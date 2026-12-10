import { extensionScope, usePluginClient } from "@checkstack/frontend-api";
import {
  SystemTabIds,
  SystemTabSectionsSlot,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { pluginMetadata, MetricstreamApi, metricstreamAccess } from "@checkstack/metricstream-common";

const ext = extensionScope(pluginMetadata);


/**
 * Section state for the hub's Signals tab: the metrics streams linked to the
 * system. Same query (and key) the section body issues.
 */
function useMetricsSectionState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(MetricstreamApi);
  const { data, isLoading } = client.listStreamsForSystem.useQuery({
    systemId,
  });
  const count = data?.streams.length ?? 0;
  return { visible: count > 0, count, loading: isLoading };
}

/** The metrics section of the system hub's Signals tab. */
export const metricstreamSystemHubExtensions = [
  ext.slot(SystemTabSectionsSlot, {
    id: "system-tab-section.metrics",
    load: () =>
      import("./components/MetricsSystemCard").then((m) => ({
        default: m.MetricsSystemCard,
      })),
    metadata: {
      tabId: SystemTabIds.signals,
      order: 20,
      readAccess: metricstreamAccess.read,
      useSectionState: useMetricsSectionState,
    },
  }),
];
