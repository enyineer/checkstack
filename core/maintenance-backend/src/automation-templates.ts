/**
 * Automation templates the maintenance plugin contributes to the editor's
 * template gallery.
 *
 * Templates are for automations Checkstack does not already do. Maintenance
 * start/end notifications reach everyone who follows the maintenance or a
 * system, so there is no template for them. What Checkstack does NOT do
 * on its own is carry a window over to the systems that depend on the one in
 * maintenance: their own health alerts still fire and their status pages show
 * an outage while the upstream is down on purpose.
 */
import {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/maintenance-common";
import { maintenanceUpdatedTrigger } from "./automations";
import { MAINTENANCE_OUTCOME_IDS } from "./automation-outcomes";

const maintenanceId = (id: string) => qualifiedCapabilityId({ pluginMetadata, id });

const MAINTENANCE_STARTS = maintenanceId(MAINTENANCE_OUTCOME_IDS.starts);
const MAINTENANCE_UPDATED = maintenanceId(maintenanceUpdatedTrigger.id);
const MAINTENANCE_CREATE = maintenanceId("create");
const MAINTENANCE_ADD_UPDATE = maintenanceId("add_update");

/**
 * A window that covers the upstream system starts. The outcome fires on the
 * start edge, both for a window that moves to in progress later and for one
 * created in progress. The window this automation creates covers only the
 * dependent system, so it is outside the target and never re-triggers it.
 */
const UPSTREAM = { systems: ["REPLACE_UPSTREAM_SYSTEM"] };

/** A window that already covers the dependent system needs no extra window. */
const NOT_ALREADY_COVERING_DEPENDENT =
  "!(trigger.payload.systemIds | contains('REPLACE_DEPENDENT_SYSTEM'))";

/**
 * The dependent window has not reached its own scheduled end yet, so the
 * upstream window ended EARLY and the dependent one is still open. When the
 * upstream ends on schedule the dependent window (same end) closes by itself
 * and the final step is skipped instead of failing on an ended window.
 */
const DEPENDENT_WINDOW_STILL_OPEN =
  "!(artifacts.cover_dependent.window.endAt | older_than(0))";

export const extendMaintenanceToDependentSystem = defineAutomationTemplate({
  id: "extend-maintenance-to-dependent-system",
  name: "Put a dependent system into maintenance with its upstream",
  description:
    "When a maintenance window starts on a system, puts a system that depends on it into maintenance for the same time, with its health alerts silenced. Ends the extra window early if the upstream window ends early.",
  category: "Maintenance",
  icon: "Network",
  definition: {
    name: "Put a dependent system into maintenance with its upstream",
    description:
      "Mirrors the upstream system's maintenance window onto the dependent system and closes it when the upstream window ends.",
    triggers: [
      {
        id: "started",
        event: MAINTENANCE_STARTS,
        target: UPSTREAM,
        filter: NOT_ALREADY_COVERING_DEPENDENT,
      },
    ],
    conditions: [],
    // One run per upstream window: later edits of the running window are
    // skipped instead of opening a second dependent window.
    mode: "single",
    concurrency_scope: "context_key",
    actions: [
      {
        id: "cover_dependent",
        action: MAINTENANCE_CREATE,
        config: {
          title: "Upstream maintenance",
          description:
            "A system this one depends on is in maintenance until {{ trigger.payload.endAt }}. Opened automatically.",
          systemIds: ["REPLACE_DEPENDENT_SYSTEM"],
          startAt: "{{ now }}",
          // Ends with the upstream window on its own.
          endAt: "{{ trigger.payload.endAt }}",
          suppressNotifications: true,
        },
      },
      {
        id: "await_upstream_end",
        // Waits for THIS upstream window (the run's context key) to end or be
        // called off, at most 30 days.
        wait_for_trigger: {
          event: MAINTENANCE_UPDATED,
          filter:
            "trigger.payload.status == 'completed' || trigger.payload.status == 'cancelled'",
          timeout_seconds: 30 * 24 * 60 * 60,
        },
      },
      {
        id: "if_dependent_still_open",
        choose: [
          {
            when: DEPENDENT_WINDOW_STILL_OPEN,
            sequence: [
              {
                id: "end_dependent",
                action: MAINTENANCE_ADD_UPDATE,
                config: {
                  maintenanceId: "{{ artifacts.cover_dependent.window.maintenanceId }}",
                  message: "The upstream maintenance has ended early.",
                  statusChange: "completed",
                },
              },
            ],
          },
        ],
      },
    ],
  },
});

/** Every template this plugin contributes, in gallery order. */
export const maintenanceAutomationTemplates: AutomationTemplateInput[] = [
  extendMaintenanceToDependentSystem,
];
