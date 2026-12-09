import type {
  AutomationOptionsResolver,
  AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import { collectAllPages } from "@checkstack/common";
import { IncidentApi, INCIDENT_OPTIONS_RESOLVER } from "@checkstack/incident-common";

/** Automation-editor picker over the open incidents the user can read. */
export function buildIncidentAutomationResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Record<string, AutomationOptionsResolver> {
  return {
    [INCIDENT_OPTIONS_RESOLVER]: async () => {
      const incidentClient = rpcApi.forPlugin(IncidentApi);
      const { items: incidents } = await collectAllPages({
        fetchPage: ({ limit, offset }) =>
          incidentClient.listIncidents({ limit, offset }),
      });
      return incidents.map((incident) => ({
        value: incident.id,
        label: incident.title,
        description: incident.status,
      }));
    },
  };
}
