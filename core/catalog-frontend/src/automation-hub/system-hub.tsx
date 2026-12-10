import { extensionScope, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemTabIds,
  SystemTabsSlot,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import {
  AutomationApi,
  automationAccess,
  automationRoutes,
} from "@checkstack/automation-common";
import { automationsForSystemHref } from "@checkstack/automation-frontend";
import { automationsTabState, systemRunsQueryInput } from "./system-hub.logic";

const ext = extensionScope({ pluginId: "catalog", idPrefix: "automation" });


/** Automations tab badge: the same query (and key) the tab body issues. */
function useAutomationsTabState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(AutomationApi);
  const { data, isLoading } = client.listRunsForSystem.useQuery(
    systemRunsQueryInput({ systemId }),
    { enabled: systemId !== "" },
  );
  return automationsTabState({
    automations: data?.automations,
    loading: isLoading,
  });
}

/**
 * Every system hub contribution of the automation plugin: the Automations tab
 * (shown only when an automation ran for the system; not configurable, since
 * automations are not authored per system).
 */
export const automationSystemHubExtensions = [
  ext.slot(SystemTabsSlot, {
    id: "system-tab.automations",
    load: () =>
      import("./SystemAutomationsTab").then((m) => ({
        default: m.SystemAutomationsTab,
      })),
    metadata: {
      id: SystemTabIds.automations,
      label: "Automations",
      order: 90,
      readAccess: automationAccess.read,
      useTabState: useAutomationsTabState,
      globalLink: ({ systemId, systemName }) => ({
        href: automationsForSystemHref({
          listPath: resolveRoute(automationRoutes.routes.list),
          systemId,
          systemName,
        }),
        label: "View in Automations",
        accessRule: automationAccess.read,
      }),
    },
  }),
];
