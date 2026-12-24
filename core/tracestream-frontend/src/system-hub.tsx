import { extensionScope } from "@checkstack/frontend-api";
import { SystemTabIds, defineSystemTabSection } from "@checkstack/catalog-common";
import { pluginMetadata, TracestreamApi } from "@checkstack/tracestream-common";

const ext = extensionScope({ plugin: pluginMetadata });

/** The traces section of the system hub's Signals tab. */
export const tracestreamSystemHubExtensions = [
  // Badge: the traces streams linked to the system. Same query (and key) the
  // section body issues.
  defineSystemTabSection({
    scope: ext,
    extensionId: "system-tab-section.traces",
    tabId: SystemTabIds.signals,
    order: 30,
    source: {
      api: TracestreamApi,
      procedure: "listStreamsForSystem",
      input: ({ systemId }) => ({ systemId }),
      state: ({ data }) => ({ count: data?.streams.length ?? 0 }),
    },
    // What stood out lately: without it the card shows only the number.
    optionalReads: [TracestreamApi.contract.listLinkedStreamStatuses],
    load: () =>
      import("./components/TraceSystemLinksCard").then((m) => ({
        default: m.TraceSystemLinksCard,
      })),
  }),
];
