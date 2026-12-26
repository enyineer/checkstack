import { useAllIncidents } from "./use-all-incidents";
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
  type SystemActionState,
  type SystemSituation,
  type System,
} from "@checkstack/catalog-common";
import {
  pluginMetadata,
  incidentContract,
  incidentRoutes,
} from "@checkstack/incident-common";
import { incidentsIndexGate } from "./gates";
import { IncidentApi } from "./api";
import {
  incidentsTabState,
  pickBannerIncident,
  shouldOfferDeclare,
  systemIncidentsQueryInput,
  declareIncidentHref,
} from "./system-hub.logic";

const ext = extensionScope({ plugin: pluginMetadata });



/** Banner primary: "Open INC-208" while an incident is open for the system. */
function useOpenIncidentAction({
  situation,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const incident = pickBannerIncident({ situation });
  return {
    visible: incident !== undefined,
    label: incident ? `Open ${incident.reference}` : "Open incident",
    href: incident?.href,
  };
}

/** Whether the caller may declare an incident (contract-derived gate). */
function useCanDeclare(): boolean {
  const accessApi = useApi(accessApiRef);
  return accessApi.useProcedureAccess(IncidentApi.contract.createIncident)
    .allowed;
}

/** Banner primary: "Report incident" when failing with nothing declared. */
function useDeclareIncidentPrimary({
  system,
  situation,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const canDeclare = useCanDeclare();
  return {
    visible: canDeclare && shouldOfferDeclare({ situation }),
    label: "Report incident",
    href: declareIncidentHref({ systemId: system.id }),
  };
}

/** Header menu: "Report incident", always offered to who may create one. */
function useDeclareIncidentMenu({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const canDeclare = useCanDeclare();
  return {
    visible: canDeclare,
    label: "Report incident",
    href: declareIncidentHref({ systemId: system.id }),
  };
}

const declareIncidentAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.declare",
  metadata: {
    placement: "menu",
    order: 10,
    group: "respond",
    useAction: useDeclareIncidentMenu,
  },
});

/** Every system hub contribution of the incident plugin. */
export const incidentSystemHubExtensions = [
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.incidents",
    id: SystemTabIds.incidents,
    label: "Incidents",
    order: 40,
    configurable: true,
    emptyState: {
      title: "No incidents yet",
      things: "incidents",
      description:
        "People report an incident when users notice a problem. A failing health check alone does not make one.",
      action: declareIncidentAction,
    },
    // Badge: the same query (and key) the tab body issues. The list is read
    // page by page, so the data comes from a hook; the gate still derives from
    // the procedure it reads.
    source: {
      access: IncidentApi.contract.listIncidents,
      useData: ({ systemId }) =>
        useAllIncidents({ filters: systemIncidentsQueryInput({ systemId }) }),
      state: ({ data, loading }) =>
        incidentsTabState({ incidents: data?.items, loading }),
    },
    load: () =>
      import("./components/SystemIncidentsTab").then((m) => ({
        default: m.SystemIncidentsTab,
      })),
    globalLink: ({ systemId }) => ({
      href: systemFilterHref({ route: incidentRoutes.routes.overview, systemId }),
      label: "All incidents",
      gate: incidentsIndexGate,
    }),
  }),
  ext.slot(SystemOverviewCardsSlot, {
    id: "system-overview.open-incidents",
    reads: [incidentContract.getIncidentsForSystem],
    load: () =>
      import("./components/SystemOpenIncidentsCard").then((m) => ({
        default: m.SystemOpenIncidentsCard,
      })),
    metadata: {
      tabId: SystemTabIds.incidents,
      order: 30,
      width: "half",
      gate: { procedure: incidentContract.getIncidentsForSystem },
    },
  }),
  ext.metadata(SystemActionsSlot, {
    id: "system-action.open-incident",
    metadata: {
      placement: "primary",
      precedence: 100,
      group: "respond",
      useAction: useOpenIncidentAction,
    },
  }),
  ext.metadata(SystemActionsSlot, {
    id: "system-action.declare-primary",
    metadata: {
      placement: "primary",
      precedence: 50,
      group: "respond",
      useAction: useDeclareIncidentPrimary,
    },
  }),
  declareIncidentAction,
];
