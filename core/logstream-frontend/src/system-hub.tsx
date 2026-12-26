import { extensionScope } from "@checkstack/frontend-api";
import { SystemTabIds, defineSystemTabSection } from "@checkstack/catalog-common";
import { pluginMetadata, LogstreamApi } from "@checkstack/logstream-common";

const ext = extensionScope({ plugin: pluginMetadata });

/** The logs section of the system hub's Signals tab. */
export const logstreamSystemHubExtensions = [
  // Badge: the logs streams linked to the system. Same query (and key) the
  // section body issues.
  defineSystemTabSection({
    scope: ext,
    extensionId: "system-tab-section.logs",
    tabId: SystemTabIds.signals,
    order: 10,
    source: {
      api: LogstreamApi,
      procedure: "listStreamsForSystem",
      input: ({ systemId }) => ({ systemId }),
      state: ({ data }) => ({ count: data?.streams.length ?? 0 }),
    },
    // What stood out lately: without it the card shows only the number.
    optionalReads: [LogstreamApi.contract.listLinkedStreamStatuses],
    load: () =>
      import("./components/LogsSystemCard").then((m) => ({
        default: m.LogsSystemCard,
      })),
  }),
];
