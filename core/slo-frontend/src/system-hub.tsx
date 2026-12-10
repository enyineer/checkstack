import {
  accessApiRef,
  extensionScope,
  useApi,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemActionsSlot,
  SystemOverviewCardsSlot,
  SystemTabIds,
  defineSystemTab,
  type System,
  type SystemActionState,
  type SystemSituation,
} from "@checkstack/catalog-common";
import { pluginMetadata, SloApi, sloAccess, sloRoutes } from "@checkstack/slo-common";
import { addSloHref, slosTabState } from "./system-hub.logic";

const ext = extensionScope(pluginMetadata);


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

const addSloAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.add-slo",
  metadata: {
    placement: "menu",
    priority: 20,
    group: "monitor",
    useAction: useAddSloAction,
  },
});

/** Every system hub contribution of the SLO plugin. */
export const sloSystemHubExtensions = [
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.slos",
    id: SystemTabIds.slos,
    label: "SLOs",
    order: 20,
    configurable: true,
    emptyState: {
      title: "No SLOs yet",
      description:
        "An SLO sets a target for this system's availability and tracks how much error budget is left. Add the first one to start tracking it.",
      action: addSloAction,
    },
    // Badge: the same query (and key) the tab body issues.
    source: {
      api: SloApi,
      procedure: "getObjectivesForSystem",
      input: ({ systemId }) => ({ systemId }),
      state: ({ data, loading }) => slosTabState({ objectives: data, loading }),
    },
    load: loadSloPanel,
    globalLink: ({ systemId }) => ({
      href: `${resolveRoute(sloRoutes.routes.overview)}?system=${encodeURIComponent(systemId)}`,
      label: "All SLOs",
      accessRule: sloAccess.slo.read,
    }),
  }),
  ext.slot(SystemOverviewCardsSlot, {
    id: "system-overview.objectives",
    load: loadSloPanel,
    metadata: {
      tabId: SystemTabIds.slos,
      order: 20,
      // The SLO cards bring their own two-column grid.
      width: "full",
      readAccess: sloAccess.slo.read,
    },
  }),
  addSloAction,
];
