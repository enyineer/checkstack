import {
  accessApiRef,
  createSlotExtension,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemActionsSlot,
  SystemOverviewCardsSlot,
  SystemTabIds,
  SystemTabsSlot,
  type System,
  type SystemActionState,
  type SystemSituation,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { SloApi, sloAccess, sloRoutes } from "@checkstack/slo-common";
import { addSloHref, slosTabState } from "./system-hub.logic";

/** SLOs tab badge: the same query (and key) the tab body issues. */
function useSlosTabState({ systemId }: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(SloApi);
  const { data, isLoading } = client.getObjectivesForSystem.useQuery(
    { systemId },
    { enabled: systemId !== "" },
  );
  return slosTabState({ objectives: data, loading: isLoading });
}

/** Header menu: "Add SLO" for who may create one. */
function useAddSloAction({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useProcedureAccess(
    SloApi.contract.createObjective,
  );
  return {
    visible: allowed,
    label: "Add SLO",
    href: addSloHref({ systemId: system.id }),
  };
}

const loadSloPanel = () =>
  import("./components/SystemSloPanel").then((m) => ({
    default: m.SystemSloPanel,
  }));

/** Every system hub contribution of the SLO plugin. */
export const sloSystemHubExtensions = [
  createSlotExtension(SystemTabsSlot, {
    id: "slo.system-tab.slos",
    load: loadSloPanel,
    metadata: {
      id: SystemTabIds.slos,
      label: "SLOs",
      order: 20,
      readAccess: sloAccess.slo.read,
      configurable: true,
      emptyState: {
        title: "No SLOs yet",
        description:
          "An SLO sets a target for this system's availability and tracks how much error budget is left. Add the first one to start tracking it.",
        actionId: "slo.system-action.add-slo",
      },
      useTabState: useSlosTabState,
      globalLink: ({ systemId }) => ({
        href: `${resolveRoute(sloRoutes.routes.overview)}?system=${encodeURIComponent(systemId)}`,
        label: "All SLOs",
        accessRule: sloAccess.slo.read,
      }),
    },
  }),
  createSlotExtension(SystemOverviewCardsSlot, {
    id: "slo.system-overview.objectives",
    load: loadSloPanel,
    metadata: {
      tabId: SystemTabIds.slos,
      order: 20,
      // The SLO cards bring their own two-column grid.
      width: "full",
      readAccess: sloAccess.slo.read,
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "slo.system-action.add-slo",
    component: () => null,
    metadata: {
      placement: "menu",
      priority: 20,
      group: "monitor",
      useAction: useAddSloAction,
    },
  }),
];
