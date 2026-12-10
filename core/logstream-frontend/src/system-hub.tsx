import { extensionScope, usePluginClient } from "@checkstack/frontend-api";
import {
  SystemTabIds,
  SystemTabSectionsSlot,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { pluginMetadata, LogstreamApi, logstreamAccess } from "@checkstack/logstream-common";

const ext = extensionScope(pluginMetadata);


/**
 * Section state for the hub's Signals tab: the logs streams linked to the
 * system. Same query (and key) the section body issues.
 */
function useLogsSectionState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(LogstreamApi);
  const { data, isLoading } = client.listStreamsForSystem.useQuery({
    systemId,
  });
  const count = data?.streams.length ?? 0;
  return { visible: count > 0, count, loading: isLoading };
}

/** The logs section of the system hub's Signals tab. */
export const logstreamSystemHubExtensions = [
  ext.slot(SystemTabSectionsSlot, {
    id: "system-tab-section.logs",
    load: () =>
      import("./components/LogsSystemCard").then((m) => ({
        default: m.LogsSystemCard,
      })),
    metadata: {
      tabId: SystemTabIds.signals,
      order: 10,
      readAccess: logstreamAccess.read,
      useSectionState: useLogsSectionState,
    },
  }),
];
