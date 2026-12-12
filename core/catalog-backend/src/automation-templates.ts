/**
 * Automation templates the catalog plugin contributes to the editor's
 * template gallery.
 *
 * Templates are for automations Checkstack does not already do. The catalog
 * keeps no record of a system's incident history in its own metadata; this
 * template writes one, so the last incident shows on the system and other
 * automations, scripts and the API can read it from the system record.
 */
import {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/catalog-common";

const UPDATE_METADATA = qualifiedCapabilityId({ pluginMetadata, id: "update_metadata" });

/**
 * The incident plugin's outcome, named by id (this plugin does not depend on
 * it). Without the incident plugin the template is withheld at boot;
 * `scripts/automation-templates.test.ts` validates it with the real outcome.
 */
const INCIDENT_OPENED = "incident.incident_opened";

export const recordLastIncidentOnSystems = defineAutomationTemplate({
  id: "record-last-incident-on-systems",
  name: "Record the last incident on each affected system",
  description:
    "When an incident is opened on the systems you pick, writes its time, id and severity into the metadata of every affected system, so each system shows when it last had an incident and other automations can use it.",
  category: "Catalog",
  icon: "FilePenLine",
  definition: {
    name: "Record the last incident on each affected system",
    description:
      "Sets last_incident_at, last_incident_id and last_incident_severity on every system of a new incident.",
    triggers: [
      {
        event: INCIDENT_OPENED,
        // The operator picks the systems (a group, a team, single systems).
        target: { groups: ["REPLACE_GROUP"] },
        // Every severity counts; raise it to record only bigger incidents.
        config: { minSeverity: "minor" },
      },
    ],
    conditions: [],
    actions: [
      {
        id: "each_system",
        repeat: {
          for_each: "trigger.payload.systemIds",
          sequence: [
            {
              id: "record",
              action: UPDATE_METADATA,
              config: {
                systemId: "{{ repeat.item }}",
                // Only these keys change; the system's other metadata stays.
                strategy: "merge",
                metadata: {
                  last_incident_at: "{{ trigger.payload.createdAt | default(now) }}",
                  last_incident_id: "{{ trigger.payload.incidentId }}",
                  last_incident_severity: "{{ trigger.payload.severity }}",
                },
              },
            },
          ],
        },
      },
    ],
  },
});

/** Every template this plugin contributes, in gallery order. */
export const catalogAutomationTemplates: AutomationTemplateInput[] = [
  recordLastIncidentOnSystems,
];
