import { extensionScope } from "@checkstack/frontend-api";
import { SystemTabIds, defineSystemTabSection } from "@checkstack/catalog-common";
import { pluginMetadata, MetricstreamApi } from "@checkstack/metricstream-common";

const ext = extensionScope({ plugin: pluginMetadata });

/** The metrics section of the system hub's Signals tab. */
export const metricstreamSystemHubExtensions = [
  // Badge: the metrics streams linked to the system. Same query (and key) the
  // section body issues.
  defineSystemTabSection({
    scope: ext,
    extensionId: "system-tab-section.metrics",
    tabId: SystemTabIds.signals,
    order: 20,
    source: {
      api: MetricstreamApi,
      procedure: "listStreamsForSystem",
      input: ({ systemId }) => ({ systemId }),
      state: ({ data }) => ({ count: data?.streams.length ?? 0 }),
    },
    // What stood out lately: without it the card shows only the number.
    optionalReads: [MetricstreamApi.contract.listLinkedStreamStatuses],
    load: () =>
      import("./components/MetricsSystemCard").then((m) => ({
        default: m.MetricsSystemCard,
      })),
  }),
];
