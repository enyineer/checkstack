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
  type SystemActionState,
  type SystemSituation,
  type SystemTabStateInput,
  type SystemTabState,
  type System,
} from "@checkstack/catalog-common";
import { incidentAccess, incidentRoutes } from "@checkstack/incident-common";
import { IncidentApi } from "./api";
import {
  incidentsTabState,
  pickBannerIncident,
  shouldOfferDeclare,
  systemIncidentsQueryInput,
  declareIncidentHref,
} from "./system-hub.logic";


/** Incidents tab badge: the same query (and key) the tab body issues. */
function useIncidentsTabState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(IncidentApi);
  const { data, isLoading } = client.listIncidents.useQuery(
    systemIncidentsQueryInput({ systemId }),
  );
  return incidentsTabState({ incidents: data?.incidents, loading: isLoading });
}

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

/** Banner primary: "Declare incident" when failing with nothing declared. */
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
    label: "Declare incident",
    href: declareIncidentHref({ systemId: system.id }),
  };
}

/** Header menu: "Declare incident", always offered to who may create one. */
function useDeclareIncidentMenu({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const canDeclare = useCanDeclare();
  return {
    visible: canDeclare,
    label: "Declare incident",
    href: declareIncidentHref({ systemId: system.id }),
  };
}

/** Every system hub contribution of the incident plugin. */
export const incidentSystemHubExtensions = [
  createSlotExtension(SystemTabsSlot, {
    id: "incident.system-tab.incidents",
    load: () =>
      import("./components/SystemIncidentsTab").then((m) => ({
        default: m.SystemIncidentsTab,
      })),
    metadata: {
      id: SystemTabIds.incidents,
      label: "Incidents",
      order: 40,
      readAccess: incidentAccess.incident.read,
      configurable: true,
      useTabState: useIncidentsTabState,
      globalLink: ({ systemId }) => ({
        href: `${resolveRoute(incidentRoutes.routes.overview)}?system=${encodeURIComponent(systemId)}`,
        label: "All incidents",
        accessRule: incidentAccess.incident.read,
      }),
    },
  }),
  createSlotExtension(SystemOverviewCardsSlot, {
    id: "incident.system-overview.open-incidents",
    load: () =>
      import("./components/SystemOpenIncidentsCard").then((m) => ({
        default: m.SystemOpenIncidentsCard,
      })),
    metadata: {
      tabId: SystemTabIds.incidents,
      order: 30,
      width: "half",
      readAccess: incidentAccess.incident.read,
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "incident.system-action.open-incident",
    component: () => null,
    metadata: {
      placement: "primary",
      priority: 100,
      group: "respond",
      useAction: useOpenIncidentAction,
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "incident.system-action.declare-primary",
    component: () => null,
    metadata: {
      placement: "primary",
      priority: 50,
      group: "respond",
      useAction: useDeclareIncidentPrimary,
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "incident.system-action.declare",
    component: () => null,
    metadata: {
      placement: "menu",
      priority: 10,
      group: "respond",
      useAction: useDeclareIncidentMenu,
    },
  }),
];
