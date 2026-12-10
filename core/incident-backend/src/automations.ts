/**
 * Incident triggers + actions registered with the Automation platform.
 *
 * Triggers are declared here and attached to the `incident` entity (they fire
 * on its changes); actions wrap the existing `IncidentService` methods so
 * operators can compose them into automation flows (e.g. "when an
 * incident is created, file a Jira ticket and post an update").
 *
 * Each trigger declares a `contextKey` extractor returning the
 * `incidentId` — the dispatch engine uses it to scope artifact lookups
 * and to match `wait_for_trigger` waits against the same incident.
 */
import { defineArtifactType } from "@checkstack/automation-backend";
import { z } from "zod";
import {
  configBoolean,
  configString,
  Versioned,
  withConfigMeta,
  type EventBus,
} from "@checkstack/backend-api";
import {
  CATALOG_SYSTEM_OPTIONS_RESOLVER,
  CatalogApi,
} from "@checkstack/catalog-common";
import type {
  ActionDefinition,
  EntityChanged,
  EntityHandle,
} from "@checkstack/automation-backend";
import {
  defineEntityTrigger,
  dryRunPlan,
  dryRunProblems,
} from "@checkstack/automation-backend";
import {
  IncidentSeverityEnum,
  IncidentStatusEnum,
  type IncidentLifecycleAction,
  INCIDENT_OPTIONS_RESOLVER,
} from "@checkstack/incident-common";

import type { IncidentService } from "./service";
import { emitIncidentLifecycleChanged } from "./hooks";
import {
  toIncidentEntityState,
  writeIncidentEntity,
  type IncidentEntityState,
} from "./incident-entity";

// ─── Payload schemas — match the hook payloads exactly ─────────────────

// NOTE (reactive entity payload mapper): the reactive `incident` entity state
// is only `{ status, severity, systemIds }`. The descriptive fields below
// (`title`, `description`, `createdAt`, `resolvedAt`) are NOT derivable from an
// entity change, so they are OPTIONAL — the entity-driven `trigger.payload`
// (see `incidentChangeToPayload`) carries `incidentId` / `systemIds` /
// `severity` / `status` / `statusChange` only. They stay in the schema for
// editor introspection / forward compatibility.
const incidentCreatedPayloadSchema = z.object({
  incidentId: z.string(),
  systemIds: z.array(z.string()),
  title: z.string().optional(),
  description: z.string().optional(),
  severity: IncidentSeverityEnum,
  status: IncidentStatusEnum,
  createdAt: z.string().optional(),
});

const incidentUpdatedPayloadSchema = z.object({
  incidentId: z.string(),
  systemIds: z.array(z.string()),
  title: z.string().optional(),
  description: z.string().optional(),
  severity: IncidentSeverityEnum,
  status: IncidentStatusEnum,
  statusChange: IncidentStatusEnum.optional(),
});

const incidentResolvedPayloadSchema = z.object({
  incidentId: z.string(),
  systemIds: z.array(z.string()),
  title: z.string().optional(),
  severity: IncidentSeverityEnum,
  resolvedAt: z.string().optional(),
});

// ─── Triggers ──────────────────────────────────────────────────────────

// These triggers are ENTITY-DRIVEN: the `incident` entity (see
// `incident-entity.ts`) declares them, and `when` decides which changes fire
// each one. Their qualified ids (`incident.created` / `.updated` /
// `.resolved`) are what stored automations reference.

/** Does this change flip the incident INTO `resolved`? */
const becameResolved = (changed: EntityChanged): boolean =>
  changed.next?.["status"] === "resolved" &&
  changed.prev?.["status"] !== "resolved";

export const incidentCreatedTrigger = defineEntityTrigger({
  id: "created",
  label: "Incident created",
  description: "Fires when a new incident is created",
  category: "Incidents",
  icon: "CircleAlert",
  payloadSchema: incidentCreatedPayloadSchema,
  contextKey: (p) => p.incidentId,
  when: (changed) => changed.prev === null && changed.next !== null,
});

// NOTE: a resolution fires only `incident.resolved`, never also the generic
// `incident.updated`; a tombstone (delete) fires nothing.
export const incidentUpdatedTrigger = defineEntityTrigger({
  id: "updated",
  label: "Incident updated",
  description:
    "Fires when an incident's reactive state changes (status, severity, or affected systems). A comment-only update does not fire this trigger.",
  category: "Incidents",
  icon: "CircleAlert",
  payloadSchema: incidentUpdatedPayloadSchema,
  contextKey: (p) => p.incidentId,
  when: (changed) =>
    changed.prev !== null && changed.next !== null && !becameResolved(changed),
});

export const incidentResolvedTrigger = defineEntityTrigger({
  id: "resolved",
  label: "Incident resolved",
  description: "Fires when an incident is marked as resolved",
  category: "Incidents",
  icon: "CircleCheck",
  payloadSchema: incidentResolvedPayloadSchema,
  contextKey: (p) => p.incidentId,
  when: (changed) =>
    changed.prev !== null && changed.next !== null && becameResolved(changed),
});

/** All incident triggers, in the order they are declared on the entity. */
export const incidentTriggers = [
  incidentCreatedTrigger,
  incidentUpdatedTrigger,
  incidentResolvedTrigger,
];

// ─── incident artifact type ────────────────────────────────────────────

/**
 * The `incident` artifact represents an incident opened by an upstream
 * action (e.g. `incident.create`). Downstream actions in the same run
 * (`incident.resolve`, `incident.add_update`, `incident.update_status`)
 * can consume it to act on that incident without the operator repeating
 * the id — the open-then-wait-then-resolve flow the default auto-incident
 * automations rely on.
 */
const incidentDataSchema = z.object({
  incidentId: z.string(),
  status: z.string(),
  severity: z.string(),
  systemIds: z.array(z.string()),
});

export const incidentArtifactType = defineArtifactType({
  id: "incident",
  label: "Incident",
  description: "An incident opened by an upstream automation action",
  schema: incidentDataSchema,
});

// ─── Action configs ────────────────────────────────────────────────────

const incidentCreateConfigSchema = z.object({
  title: configString({
    "x-help": {
      summary: "A short headline people see on the status page and in notifications.",
      details:
        "Say what users notice, not the internal cause. {{ }} templates can add the system or check name from the event.",
      example: "{{ trigger.payload.systemName }} is responding slowly",
    },
  })
    .min(1)
    .max(200)
    .describe("Incident title shown on the status page and in notifications"),
  description: z.string().max(10_000).optional().describe("Longer explanation of what is affected"),
  severity: withConfigMeta(IncidentSeverityEnum.describe("How severe the incident is"), {
    "x-help": {
      summary: "How bad the incident is: minor, major or critical.",
      details:
        "It labels the incident and its notifications. Map it from the event with a template if the trigger carries a severity, otherwise pick a fixed value.",
      example: "major",
    },
  }),
  systemIds: withConfigMeta(
    z
      .array(
        configString({
          "x-options-resolver": CATALOG_SYSTEM_OPTIONS_RESOLVER,
          "x-searchable": true,
        }).max(200).describe("An affected system"),
      )
      .min(1)
      .max(500),
    {
      "x-help": {
        summary: "The systems the incident is about. Add at least one.",
        details:
          "Each row is one system: pick it or use a template such as {{ trigger.payload.systemId }}. A single row cannot hold a list of ids.",
      },
    },
  )
    .describe("The systems this incident affects")
    .meta({ title: "Affected systems" }),
  initialMessage: configString({
    "x-help": {
      summary: "The first update on the incident's timeline.",
      details:
        "Tell readers what is known and what happens next. Leave it empty to start with no update.",
      example: "We are investigating failed checks on {{ trigger.payload.systemName }}.",
    },
  })
    .max(10_000)
    .optional()
    .describe("First entry of the incident's update timeline"),
  suppressNotifications: configBoolean({
    "x-help": {
      summary: "Stop health-change alerts for these systems while the incident is open.",
      details:
        "People already know about the problem from the incident, so this avoids a flood of repeated alerts. Alerts resume when the incident is resolved.",
    },
  })
    .optional()
    .default(false)
    .describe("Silence health-change notifications for the affected systems while the incident is open"),
  /**
   * When true, reuse an existing OPEN incident on the first target
   * system instead of opening a duplicate (the old auto-incident
   * `findActiveAutoIncident(systemId)` semantic). The reused incident is
   * returned as the produced `incident` artifact so downstream
   * resolve/update actions still work. Default false — existing and
   * custom automations always create.
   */
  dedupe_open_for_system: configBoolean({
    "x-help": {
      summary: "Reuse an open incident on the first system instead of opening another one.",
      details:
        "Turn it on when the trigger can fire repeatedly for the same problem. The reused incident is passed on to later steps exactly like a new one.",
    },
  })
    .optional()
    .default(false)
    .describe("Reuse the system's already-open incident instead of opening a duplicate")
    .meta({ title: "Reuse open incident" }),
});

/** The incident a close/update action targets (optional: see below). */
const targetIncidentId = configString({
  "x-options-resolver": INCIDENT_OPTIONS_RESOLVER,
  "x-searchable": true,
  "x-help": {
    summary: "Which incident to change. Usually left empty.",
    details:
      "Empty means the open incident this automation created earlier for the same subject (usually the system), even in an earlier run. Pick one or use a template only when the incident comes from somewhere else.",
    example: "{{ trigger.payload.incidentId }}",
  },
}).max(200)
  .optional()
  .describe(
    "The incident to act on. Leave empty to use the incident an earlier step of this automation opened for the same context.",
  )
  .meta({ title: "Incident" });

// `incidentId` is optional on the close/update actions: when omitted the
// action falls back to the upstream `incident` artifact in run scope
// (config takes priority, else artifact). Mirrors Jira's resolveIssueKey.
const incidentResolveConfigSchema = z.object({
  incidentId: targetIncidentId,
  message: configString({
    "x-help": {
      summary: "The closing update readers see on the resolved incident.",
      example: "Checks on {{ trigger.payload.systemName }} are healthy again.",
    },
  })
    .max(10_000)
    .optional()
    .describe("Closing note added to the incident timeline"),
});

const incidentAddUpdateConfigSchema = z.object({
  incidentId: targetIncidentId,
  message: configString({
    "x-help": {
      summary: "The text of the timeline update.",
      details: "{{ }} templates can include live values from the event or earlier steps.",
      example: "Root cause found: {{ artifacts.triage.analysis.summary }}",
    },
  })
    .min(1)
    .max(10_000)
    .describe("The update to post on the incident timeline"),
  statusChange: withConfigMeta(
    IncidentStatusEnum.describe(
      "Optionally move the incident to this status with the update",
    ),
    {
      "x-help": {
        summary: "Also move the incident to this status. Leave empty to keep the current one.",
        details:
          "Statuses go investigating, identified, fixing, monitoring, resolved. Choosing resolved closes the incident.",
        example: "monitoring",
      },
    },
  ).optional(),
});

const incidentUpdateStatusConfigSchema = z.object({
  incidentId: targetIncidentId,
  status: withConfigMeta(
    IncidentStatusEnum.describe("The status to move the incident to"),
    {
      "x-help": {
        summary: "The new status of the incident.",
        details:
          "Statuses go investigating, identified, fixing, monitoring, resolved. Choosing resolved closes the incident, like the resolve action.",
        example: "identified",
      },
    },
  ),
  /**
   * Optional accompanying message. Defaults to a generic transition note
   * so the audit trail is never empty.
   */
  message: z
    .string()
    .max(10_000)
    .optional()
    .describe("Note added with the status change (a generic note is used if empty)"),
});

// ─── Action artifact shapes ────────────────────────────────────────────

interface IncidentArtifact {
  incidentId: string;
  status: string;
  severity: string;
  systemIds: string[];
}

interface IncidentUpdateArtifact {
  updateId: string;
  incidentId: string;
}

/**
 * Resolve an incident id from explicit config or fall back to the
 * upstream `incident` artifact in the run scope (config takes priority).
 * Mirrors Jira's `resolveIssueKey` pattern.
 */
function resolveIncidentId(
  configId: string | undefined,
  consumed: Record<string, unknown>,
): string | undefined {
  if (configId && configId.trim().length > 0) return configId;
  const incident = consumed["incident"];
  if (
    incident &&
    typeof incident === "object" &&
    "incidentId" in incident &&
    typeof (incident as { incidentId: unknown }).incidentId === "string"
  ) {
    return (incident as { incidentId: string }).incidentId;
  }
  return;
}

/**
 * The exact input handed to `service.createIncident`. Shared by `execute` and
 * `dryRun` so the dry-run payload cannot drift from the real write.
 */
export function planIncidentCreate({
  config,
}: {
  config: z.infer<typeof incidentCreateConfigSchema>;
}) {
  return {
    title: config.title,
    description: config.description,
    severity: config.severity,
    systemIds: config.systemIds,
    initialMessage: config.initialMessage,
    suppressNotifications: config.suppressNotifications,
  };
}

/** The timeline entry `update_status` posts (a generic note when none given). */
export function planStatusMessage({
  config,
}: {
  config: z.infer<typeof incidentUpdateStatusConfigSchema>;
}): string {
  return config.message ?? `Status changed to ${config.status}`;
}

const NO_INCIDENT_ERROR =
  "No incidentId given and no upstream incident artifact found";

// ─── Actions ───────────────────────────────────────────────────────────

export interface IncidentActionDeps {
  service: IncidentService;
  /**
   * Resolver for the reactive `incident` entity (§10.1). When present, the
   * `incident.create` action drives its write through `handle.mutate` so an
   * action-created incident becomes reactive like any other (6(a)). Undefined
   * in tests / before the handle is wired — the create still runs, just
   * non-reactively.
   */
  getIncidentEntity?: () => EntityHandle<IncidentEntityState> | undefined;
  /**
   * Distributed event bus used to emit `incident.lifecycle.changed` after an
   * automation-driven lifecycle mutation. Automations mutate incidents WITHOUT
   * going through the RPC router, so without this an automation resolving an
   * override-bearing incident would never notify SLO downtime reconciliation and
   * the incident-sourced downtime event would leak open. Undefined in tests.
   */
  eventBus?: EventBus;
}

export function createIncidentActions(
  deps: IncidentActionDeps,
): ActionDefinition<unknown, unknown>[] {
  const { service, getIncidentEntity, eventBus } = deps;

  const createAction: ActionDefinition<
    z.infer<typeof incidentCreateConfigSchema>,
    IncidentArtifact
  > = {
    id: "create",
    label: "Create incident",
    description: "Open a new incident affecting one or more systems",
    category: "Incidents",
    icon: "CircleAlert",
    config: new Versioned({
      version: 1,
      schema: incidentCreateConfigSchema,
    }),
    produces: incidentArtifactType,
    // Reads the systems (as the service account) and, with dedupe, the open
    // incident. Writes nothing and emits no lifecycle event.
    dryRun: async ({ config, rpcClient }) => {
      const problems: string[] = [];
      const catalog = rpcClient.forPlugin(CatalogApi);
      for (const systemId of config.systemIds) {
        const system = await catalog
          .getSystem({ systemId })
          .catch(() => null);
        if (!system) {
          problems.push(
            `System ${systemId} was not found or the service account may not read it.`,
          );
        }
      }
      if (problems.length > 0) return dryRunProblems({ problems });
      const createInput = planIncidentCreate({ config });
      if (config.dedupe_open_for_system) {
        const open = await service.findActiveIncidentForSystem(
          config.systemIds[0]!,
        );
        if (open) {
          return dryRunPlan({
            summary: `Would reuse the already-open incident ${open.id} on system ${config.systemIds[0]} instead of opening a new one.`,
            payload: { reuse: true, incidentId: open.id, status: open.status },
            externalId: open.id,
            artifact: {
              incidentId: open.id,
              status: open.status,
              severity: open.severity,
              systemIds: open.systemIds,
            },
          });
        }
      }
      return dryRunPlan({
        summary: `Would open a ${config.severity} incident "${config.title}" on ${config.systemIds.length} system(s).`,
        payload: { reuse: false, incident: createInput },
      });
    },
    execute: async ({ config, logger, runId }) => {
      const createInput = planIncidentCreate({ config });
      const handle = getIncidentEntity?.();

      // Per-system dedup (opt-in): if an open incident already exists on
      // the first target system, reuse it instead of opening a duplicate.
      // Reproduces the old auto-incident `findActiveAutoIncident` semantic
      // and keeps at most one open auto-incident per system across all the
      // default sustained/flapping automations. The check + create are
      // serialized per system inside the service (advisory lock), so two
      // concurrent triggers (e.g. sustained + flapping) for the same system
      // can't both find none and both create.
      //
      // 6(a): an action-created incident is now reactive — the create runs
      // through `handle.mutate`, so the deriver fires `incident.created` and
      // automations can trigger on it. A REUSED incident drives NO entity
      // write (it already exists and is unchanged, so no duplicate
      // `incident.created`). The id is generated up front so a real create's
      // `prev` snapshot reads the not-yet-existing row as absent.
      if (config.dedupe_open_for_system) {
        const newId = crypto.randomUUID();
        // The create (when not reused) runs INSIDE the dedup lock via
        // `onCreate`, driven through `handle.mutate` so `prev` is snapshotted
        // (absent → null) BEFORE the insert and `incident.created` fires. A
        // REUSE never calls `onCreate`, so no entity write and no duplicate
        // `incident.created` — matching the pre-reactive dedupe behavior.
        const { incident, reused } =
          await service.createIncidentDedupedForSystem(
            createInput,
            config.systemIds[0]!,
            undefined,
            newId,
            async (create) => {
              let created!: Awaited<ReturnType<typeof create>>;
              await writeIncidentEntity({
                handle,
                incidentId: newId,
                opts: { runId },
                apply: async () => {
                  created = await create();
                  return toIncidentEntityState(created);
                },
              });
              return created;
            },
          );
        if (reused) {
          logger.info(
            `Automation reused open incident ${incident.id} for system ${config.systemIds[0]} (dedupe)`,
          );
        } else {
          logger.info(`Automation created incident ${incident.id}`);
          // Only a real create is a lifecycle mutation; a REUSE changed nothing,
          // so SLO already reconciled it at its original creation.
          await emitIncidentLifecycleChanged({
            eventBus,
            payload: {
              incidentId: incident.id,
              systemIds: incident.systemIds,
              action: "created",
            },
          });
        }
        return {
          success: true,
          externalId: incident.id,
          artifact: {
            incidentId: incident.id,
            status: incident.status,
            severity: incident.severity,
            systemIds: incident.systemIds,
          },
        };
      }

      const newId = crypto.randomUUID();
      let incident!: Awaited<ReturnType<typeof service.createIncident>>;
      await writeIncidentEntity({
        handle,
        incidentId: newId,
        opts: { runId },
        apply: async () => {
          incident = await service.createIncident(createInput, undefined, newId);
          return toIncidentEntityState(incident);
        },
      });
      logger.info(`Automation created incident ${incident.id}`);
      await emitIncidentLifecycleChanged({
        eventBus,
        payload: {
          incidentId: incident.id,
          systemIds: incident.systemIds,
          action: "created",
        },
      });
      return {
        success: true,
        externalId: incident.id,
        artifact: {
          incidentId: incident.id,
          status: incident.status,
          severity: incident.severity,
          systemIds: incident.systemIds,
        },
      };
    },
  };

  const resolveAction: ActionDefinition<
    z.infer<typeof incidentResolveConfigSchema>,
    IncidentArtifact
  > = {
    id: "resolve",
    label: "Resolve incident",
    description: "Mark an existing incident as resolved",
    category: "Incidents",
    icon: "CircleCheck",
    config: new Versioned({
      version: 1,
      schema: incidentResolveConfigSchema,
    }),
    consumes: [incidentArtifactType],
    dryRun: async ({ config, consumedArtifacts }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) return dryRunProblems({ problems: [`${NO_INCIDENT_ERROR}.`] });
      const incident = await service.getIncident(incidentId);
      if (!incident) {
        return dryRunProblems({ problems: [`Incident ${incidentId} not found.`] });
      }
      return dryRunPlan({
        summary:
          incident.status === "resolved"
            ? `Incident ${incidentId} is already resolved; resolving it again changes nothing.`
            : `Would resolve incident "${incident.title}" (${incidentId}).`,
        payload: {
          incidentId,
          before: { status: incident.status },
          after: { status: "resolved" },
          message: config.message,
        },
        externalId: incidentId,
      });
    },
    execute: async ({ config, consumedArtifacts, logger, runId }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) {
        return {
          success: false,
          error: NO_INCIDENT_ERROR,
        };
      }
      // Guard existence BEFORE the driven write so `apply` never throws on a
      // missing incident (a graceful action failure, not a run error).
      if (!(await service.getIncident(incidentId))) {
        return {
          success: false,
          error: `Incident ${incidentId} not found`,
        };
      }
      // 6(a): route the resolve through the reactive `incident` entity (like
      // the RPC router) so the status flip appends an `entity_transitions` row,
      // emits `ENTITY_CHANGED` (waking any `wait_until`), and fires the
      // `incident.resolved` deriver. `apply` performs the REAL resolve and
      // re-reads the post-write state inside the mutate window. `opts.runId`
      // masks any run-resolved secret that lands in the reactive state.
      const captured: {
        incident: NonNullable<
          Awaited<ReturnType<typeof service.resolveIncident>>
        > | null;
      } = { incident: null };
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId,
        opts: { runId },
        apply: async () => {
          const resolved = await service.resolveIncident(
            incidentId,
            config.message,
          );
          if (!resolved) {
            throw new Error(`Incident ${incidentId} not found`);
          }
          captured.incident = resolved;
          return toIncidentEntityState(resolved);
        },
      });
      const incident = captured.incident;
      if (!incident) {
        return {
          success: false,
          error: `Incident ${incidentId} not found`,
        };
      }
      logger.info(`Automation resolved incident ${incident.id}`);
      // A resolve clears any active health override, so SLO must close the
      // incident-forced downtime — the defect this notifier fixes.
      await emitIncidentLifecycleChanged({
        eventBus,
        payload: {
          incidentId: incident.id,
          systemIds: incident.systemIds,
          action: "resolved",
        },
      });
      return {
        success: true,
        externalId: incident.id,
        artifact: {
          incidentId: incident.id,
          status: incident.status,
          severity: incident.severity,
          systemIds: incident.systemIds,
        },
      };
    },
  };

  const addUpdateAction: ActionDefinition<
    z.infer<typeof incidentAddUpdateConfigSchema>,
    IncidentUpdateArtifact
  > = {
    id: "add_update",
    label: "Add incident update",
    description: "Post a status update to an existing incident",
    category: "Incidents",
    icon: "MessageSquare",
    config: new Versioned({
      version: 1,
      schema: incidentAddUpdateConfigSchema,
    }),
    consumes: [incidentArtifactType],
    dryRun: async ({ config, consumedArtifacts }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) return dryRunProblems({ problems: [`${NO_INCIDENT_ERROR}.`] });
      const incident = await service.getIncident(incidentId);
      if (!incident) {
        return dryRunProblems({ problems: [`Incident ${incidentId} not found.`] });
      }
      return dryRunPlan({
        summary: config.statusChange
          ? `Would post an update on incident "${incident.title}" and move it from ${incident.status} to ${config.statusChange}.`
          : `Would post an update on incident "${incident.title}" (status stays ${incident.status}).`,
        payload: {
          incidentId,
          message: config.message,
          statusChange: config.statusChange,
          before: { status: incident.status },
          after: { status: config.statusChange ?? incident.status },
        },
        externalId: incidentId,
      });
    },
    execute: async ({ config, consumedArtifacts, logger, runId }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) {
        return {
          success: false,
          error: NO_INCIDENT_ERROR,
        };
      }
      // 6(a): route the update through the reactive `incident` entity (like the
      // RPC router). `apply` posts the update row + (optionally) flips status,
      // then re-reads the post-write reactive state. When `statusChange` flips
      // the status to resolved the deriver fires `incident.resolved`; any other
      // status change fires `incident.updated`; an update with no status change
      // is a no-op diff (no event). `opts.runId` masks run-resolved secrets.
      const captured: {
        update: Awaited<ReturnType<typeof service.addUpdate>> | null;
        systemIds: string[];
      } = { update: null, systemIds: [] };
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId,
        opts: { runId },
        apply: async () => {
          captured.update = await service.addUpdate({
            incidentId,
            message: config.message,
            statusChange: config.statusChange,
          });
          const incident = await service.getIncident(incidentId);
          if (!incident) {
            throw new Error(`Incident ${incidentId} not found`);
          }
          captured.systemIds = incident.systemIds;
          return toIncidentEntityState(incident);
        },
      });
      const update = captured.update;
      if (!update) {
        return {
          success: false,
          error: `Incident ${incidentId} not found`,
        };
      }
      logger.info(
        `Automation added update ${update.id} to incident ${incidentId}`,
      );
      // Only a status-changing update is a lifecycle mutation SLO cares about; a
      // comment-only update changes no health-relevant state. A change to
      // resolved clears any override, so SLO must reconcile.
      if (config.statusChange) {
        await emitIncidentLifecycleChanged({
          eventBus,
          payload: {
            incidentId,
            systemIds: captured.systemIds,
            action:
              config.statusChange === "resolved" ? "resolved" : "updated",
          },
        });
      }
      return {
        success: true,
        externalId: update.id,
        artifact: {
          updateId: update.id,
          incidentId: update.incidentId,
        },
      };
    },
  };

  const updateStatusAction: ActionDefinition<
    z.infer<typeof incidentUpdateStatusConfigSchema>,
    IncidentUpdateArtifact
  > = {
    id: "update_status",
    label: "Update incident status",
    description: "Change an incident's status and post an audit update",
    category: "Incidents",
    icon: "Activity",
    config: new Versioned({
      version: 1,
      schema: incidentUpdateStatusConfigSchema,
    }),
    consumes: [incidentArtifactType],
    dryRun: async ({ config, consumedArtifacts }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) return dryRunProblems({ problems: [`${NO_INCIDENT_ERROR}.`] });
      const incident = await service.getIncident(incidentId);
      if (!incident) {
        return dryRunProblems({ problems: [`Incident ${incidentId} not found.`] });
      }
      return dryRunPlan({
        summary: `Would move incident "${incident.title}" from ${incident.status} to ${config.status} with an audit update.`,
        payload: {
          incidentId,
          message: planStatusMessage({ config }),
          before: { status: incident.status },
          after: { status: config.status },
        },
        externalId: incidentId,
      });
    },
    execute: async ({ config, consumedArtifacts, logger, runId }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) {
        return {
          success: false,
          error: NO_INCIDENT_ERROR,
        };
      }
      // 6(a): route the status flip through the reactive `incident` entity
      // (like the RPC router) so it appends an `entity_transitions` row, emits
      // `ENTITY_CHANGED` (waking any `wait_until`), and fires `incident.resolved`
      // (→ resolved) or `incident.updated`. `apply` performs the REAL write +
      // re-reads post-write state. `opts.runId` masks run-resolved secrets.
      const captured: {
        update: Awaited<ReturnType<typeof service.addUpdate>> | null;
        systemIds: string[];
      } = { update: null, systemIds: [] };
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId,
        opts: { runId },
        apply: async () => {
          captured.update = await service.addUpdate({
            incidentId,
            message: planStatusMessage({ config }),
            statusChange: config.status,
          });
          const incident = await service.getIncident(incidentId);
          if (!incident) {
            throw new Error(`Incident ${incidentId} not found`);
          }
          captured.systemIds = incident.systemIds;
          return toIncidentEntityState(incident);
        },
      });
      const update = captured.update;
      if (!update) {
        return {
          success: false,
          error: `Incident ${incidentId} not found`,
        };
      }
      logger.info(
        `Automation set incident ${incidentId} status → ${config.status}`,
      );
      // A status flip is a lifecycle mutation; a flip to resolved clears any
      // override, so SLO must reconcile the affected systems' downtime.
      const action: IncidentLifecycleAction =
        config.status === "resolved" ? "resolved" : "updated";
      await emitIncidentLifecycleChanged({
        eventBus,
        payload: {
          incidentId,
          systemIds: captured.systemIds,
          action,
        },
      });
      return {
        success: true,
        externalId: update.id,
        artifact: {
          updateId: update.id,
          incidentId: update.incidentId,
        },
      };
    },
  };

  return [
    createAction as ActionDefinition<unknown, unknown>,
    resolveAction as ActionDefinition<unknown, unknown>,
    addUpdateAction as ActionDefinition<unknown, unknown>,
    updateStatusAction as ActionDefinition<unknown, unknown>,
  ];
}
