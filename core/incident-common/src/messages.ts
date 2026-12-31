import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable labels of the incident plugin's definitions (routes, access
 * resource, tour). A plain string would also work; a `MessageRef` carries the
 * stable key `incident.<name>` a translation can attach to later.
 */
export const incidentMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    incidents: "Incidents",
    incident: "Incident",
    reportIncident: "Report incident",
    editIncident: "Edit",
    tourTitle: "Incidents",
  },
});
