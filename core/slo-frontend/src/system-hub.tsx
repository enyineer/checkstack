import {
  accessApiRef,
  extensionScope,
  useApi,
} from "@checkstack/frontend-api";
import { systemFilterHref } from "@checkstack/common";
import {
  SystemActionsSlot,
  SystemOverviewCardsSlot,
  SystemTabIds,
  defineSystemTab,
  type System,
  type SystemActionState,
  type SystemSituation,
} from "@checkstack/catalog-common";
import {
  pluginMetadata,
  SloApi,
  sloContract,
  sloRoutes,
} from "@checkstack/slo-common";
import { slosIndexGate } from "./gates";
import { addSloHref, slosTabState } from "./system-hub.logic";

const ext = extensionScope({ plugin: pluginMetadata });


/** Header menu: "New SLO" for who may create one. */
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
    label: "New SLO",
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
    order: 20,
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
      things: "SLOs",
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
      href: systemFilterHref({ route: sloRoutes.routes.overview, systemId }),
      label: "All SLOs",
      gate: slosIndexGate,
    }),
  }),
  ext.slot(SystemOverviewCardsSlot, {
    id: "system-overview.objectives",
    load: loadSloPanel,
    reads: [sloContract.getObjectivesForSystem],
    metadata: {
      tabId: SystemTabIds.slos,
      order: 20,
      // The SLO cards bring their own two-column grid.
      width: "full",
      gate: { procedure: sloContract.getObjectivesForSystem },
    },
  }),
  addSloAction,
];
