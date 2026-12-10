import { extensionScope, usePluginClient } from "@checkstack/frontend-api";
import {
  SystemTabIds,
  SystemTabSectionsSlot,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { pluginMetadata, TracestreamApi, tracestreamAccess } from "@checkstack/tracestream-common";

const ext = extensionScope(pluginMetadata);


/**
 * Section state for the hub's Signals tab: the traces streams linked to the
 * system. Same query (and key) the section body issues.
 */
function useTracesSectionState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(TracestreamApi);
  const { data, isLoading } = client.listStreamsForSystem.useQuery({
    systemId,
  });
  const count = data?.streams.length ?? 0;
  return { visible: count > 0, count, loading: isLoading };
}

/** The traces section of the system hub's Signals tab. */
export const tracestreamSystemHubExtensions = [
  ext.slot(SystemTabSectionsSlot, {
    id: "system-tab-section.traces",
    load: () =>
      import("./components/TraceSystemLinksCard").then((m) => ({
        default: m.TraceSystemLinksCard,
      })),
    metadata: {
      tabId: SystemTabIds.signals,
      order: 30,
      readAccess: tracestreamAccess.read,
      useSectionState: useTracesSectionState,
    },
  }),
];
