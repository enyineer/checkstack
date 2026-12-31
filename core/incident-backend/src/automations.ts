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
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { entityRefArray } from "@checkstack/automation-common";
import { z } from "zod";
import { type AuthUser, type EventBus } from "@checkstack/backend-api";
import type { ProblemLinkHandle } from "@checkstack/problems-backend-api";
import {
  extractErrorMessage,
  field,
  type Logger,
  configBoolean,
  configString,
  Versioned,
  withConfigMeta,
  noLongerExistsText,
} from "@checkstack/common";
import {
  catalogResourceTypes,
  CatalogApi,
} from "@checkstack/catalog-common";
import type { DefinedAction, EntityChangeOf, EntityHandle, RunAsAccess } from "@checkstack/automation-backend-api";
import { defineAction, defineEntityTrigger, dryRunPlan, dryRunProblems, readConsumedArtifact, refusedBy, runAsProblems } from "@checkstack/automation-backend-api";
import {
  INCIDENT_SEVERITIES,
  INCIDENT_SEVERITY_OPTION_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUSES,
  IncidentSeverityEnum,
  IncidentStatusEnum,
  incidentAccess,
  incidentResourceTypes,
  type IncidentWithSystems,
} from "@checkstack/incident-common";

import { timelineVerb, type IncidentAftermath } from "./aftermath";
import type { IncidentService } from "./service";
import { announceInTransaction, emitHookOf } from "./hooks";
import { linkProblemsToIncident } from "./problems";
import {
  incidentChangeToPayload,
  incidentEntity,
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
  systemIds: entityRefArray("catalog.system"),
  title: z.string().optional(),
  description: z.string().optional(),
  severity: IncidentSeverityEnum,
  status: IncidentStatusEnum,
  createdAt: z.string().optional(),
});

const incidentUpdatedPayloadSchema = z.object({
  incidentId: z.string(),
  systemIds: entityRefArray("catalog.system"),
  title: z.string().optional(),
  description: z.string().optional(),
  severity: IncidentSeverityEnum,
  status: IncidentStatusEnum,
  statusChange: IncidentStatusEnum.optional(),
});

const incidentResolvedPayloadSchema = z.object({
  incidentId: z.string(),
  systemIds: entityRefArray("catalog.system"),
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
const becameResolved = (
  changed: EntityChangeOf<IncidentEntityState>,
): boolean =>
  changed.next?.status === "resolved" && changed.prev?.status !== "resolved";

export const incidentCreatedTrigger = defineEntityTrigger({
  entity: incidentEntity,
  id: "created",
  label: "Incident created",
  description: "Fires when a new incident is created",
  category: "Incidents",
  icon: "CircleExclamationPoint",
  payloadSchema: incidentCreatedPayloadSchema,
  toPayload: incidentChangeToPayload,
  contextKey: ({ payload: p }) => p.incidentId,
  when: (changed) => changed.prev === null && changed.next !== null,
});

// NOTE: a resolution fires only `incident.resolved`, never also the generic
// `incident.updated`; a tombstone (delete) fires nothing.
export const incidentUpdatedTrigger = defineEntityTrigger({
  entity: incidentEntity,
  id: "updated",
  label: "Incident updated",
  description:
    "Fires when an incident's reactive state changes (status, severity, or affected systems). A comment-only update does not fire this trigger.",
  category: "Incidents",
  icon: "CircleExclamationPoint",
  payloadSchema: incidentUpdatedPayloadSchema,
  toPayload: incidentChangeToPayload,
  contextKey: ({ payload: p }) => p.incidentId,
  when: (changed) =>
    changed.prev !== null && changed.next !== null && !becameResolved(changed),
});

export const incidentResolvedTrigger = defineEntityTrigger({
  entity: incidentEntity,
  id: "resolved",
  label: "Incident resolved",
  description: "Fires when an incident is marked as resolved",
  category: "Incidents",
  icon: "CircleCheck",
  payloadSchema: incidentResolvedPayloadSchema,
  toPayload: incidentChangeToPayload,
  contextKey: ({ payload: p }) => p.incidentId,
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
  systemIds: entityRefArray("catalog.system"),
});

export const incidentArtifactType = defineArtifactType({
  id: "incident",
  label: "Incident",
  description: "An incident opened by an upstream automation action",
  schema: incidentDataSchema,
  // The artifact is open while its incident is: it closes when the incident
  // is resolved or deleted, so "the open incident for this system" is one
  // find_artifact lookup.
  closesWhen: {
    entity: incidentEntity,
    idField: "incidentId",
    description: "when the incident is resolved or deleted",
    isClosed: (state) => state === null || state.status === "resolved",
  },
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
  severity: field.enum(INCIDENT_SEVERITIES, {
    description: "How severe the incident is",
    labels: INCIDENT_SEVERITY_OPTION_LABELS,
    help: {
      summary: "How bad the incident is: informational (minor), major or critical.",
      details:
        "It labels the incident and its notifications. Map it from the event with a template if the trigger carries a severity, otherwise pick a fixed value.",
      example: "major",
    },
  }),
  systemIds: withConfigMeta(
    {
      schema: z
        .array(
          configString({
            "x-resource": { type: catalogResourceTypes.system, action: "read" },
          }).max(200).describe("An affected system"),
        )
        .min(1)
        .max(500),
      meta: {
        "x-help": {
          summary: "The systems the incident is about. Add at least one.",
          details:
            "Each row is one system: pick it or use a template such as {{ trigger.payload.systemId }}. A single row cannot hold a list of ids.",
        },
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
  /**
   * Problems the incident is opened from, linked exactly like the RPC
   * `createIncident({ fromProblemIds })`: the automation's service account
   * must read every problem BEFORE anything is written, the problem details go
   * only into ONE internal update, and the public title stays system-level.
   */
  fromProblemIds: withConfigMeta(
    {
      schema: z
        .array(
          configString({
            "x-help": {
              summary: "The id of a problem to link to the incident.",
              example: "0d9c3f5e-7a51-4f0c-9a43-2f1b8f6e2c11",
            },
          })
            .max(200)
            .describe("A problem id (UUID) to link"),
        )
        .max(20)
        .optional(),
      meta: {
        "x-help": {
          summary:
            "Problems this incident is opened from. They are linked to it and listed in an internal update.",
          details:
            "Each row is one problem id: a template from the event or an id from the problems read tools. The service account the automation runs as must be able to read every problem, or the step fails before anything is created. Problem and check names appear only in the internal update, so keep the title and the first message about the affected systems. When an open incident is reused, the problems are linked to it instead. Empty rows are ignored.",
        },
      },
    },
  )
    .describe(
      "Problem ids the incident is opened from (at most 20). Linked to the incident and listed in an internal update; the runAs service account must read every one. Keep the title and messages system-level.",
    )
    .meta({ title: "Linked problems" }),
});

/** The incident a close/update action targets (optional: see below). */
const targetIncidentId = configString({
  "x-resource": { type: incidentResourceTypes.incident, action: "read" },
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
      example: "Checks on {{ trigger.payload.systemName }} pass again.",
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
  statusChange: field
    .enum(INCIDENT_STATUSES, {
      description: "Optionally move the incident to this status with the update",
      labels: INCIDENT_STATUS_LABELS,
      help: {
        summary: "Also move the incident to this status. Leave empty to keep the current one.",
        details:
          "Statuses go investigating, identified, fixing, monitoring, resolved. Choosing resolved closes the incident.",
        example: "monitoring",
      },
    })
    .optional(),
});

const incidentUpdateStatusConfigSchema = z.object({
  incidentId: targetIncidentId,
  status: field.enum(INCIDENT_STATUSES, {
    description: "The status to move the incident to",
    labels: INCIDENT_STATUS_LABELS,
    help: {
      summary: "The new status of the incident.",
      details:
        "Statuses go investigating, identified, fixing, monitoring, resolved. Choosing resolved closes the incident, like the resolve action.",
      example: "identified",
    },
  }),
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

/**
 * Resolve an incident id from explicit config or fall back to the
 * upstream `incident` artifact in the run scope (config takes priority).
 * Mirrors Jira's `resolveIssueKey` pattern.
 */
function resolveIncidentId(
  configId: string | undefined,
  consumedArtifacts: Record<string, unknown>,
): string | undefined {
  if (configId && configId.trim().length > 0) return configId;
  return readConsumedArtifact({ consumedArtifacts, type: incidentArtifactType })
    ?.incidentId;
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

/**
 * The problem ids an `incident.create` step links: rendered rows trimmed,
 * empty rows (a template that rendered nothing) dropped, duplicates removed.
 */
export function planProblemIds({
  config,
}: {
  config: Pick<z.infer<typeof incidentCreateConfigSchema>, "fromProblemIds">;
}): string[] {
  const ids = (config.fromProblemIds ?? [])
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  return [...new Set(ids)];
}

/** The dry-run summary tail naming how many problems a step would link. */
function linkSummary({ problemIds }: { problemIds: string[] }): string {
  if (problemIds.length === 0) return "";
  return ` and link ${problemIds.length} problem(s) in an internal update`;
}

/**
 * Check that the automation's ACTING principal (its `runAs` service account)
 * may read every problem, BEFORE the incident is written. Mirrors the RPC
 * `createIncident({ fromProblemIds })` check with the caller. Fails closed:
 * no service account, an unresolvable one, or no problems platform is a
 * refusal with a readable reason, never a link made without the check.
 */
export async function authorizeProblemLinks({
  problemIds,
  runAs,
  problemLinks,
  resolveRunPrincipal,
}: {
  problemIds: string[];
  runAs: string | null | undefined;
  problemLinks: ProblemLinkHandle | undefined;
  resolveRunPrincipal: IncidentActionDeps["resolveRunPrincipal"];
}): Promise<
  | { ok: true; links: ProblemLinkHandle; actor: AuthUser }
  | { ok: false; error: string }
> {
  if (!problemLinks || !resolveRunPrincipal) {
    return { ok: false, error: "Problems are not available, so no problems can be linked." };
  }
  if (!runAs) {
    return {
      ok: false,
      error: "Linking problems needs the automation to run as a service account (runAs).",
    };
  }
  const actor = await resolveRunPrincipal({ runAs });
  if (!actor) {
    return { ok: false, error: `Service account "${runAs}" could not be resolved.` };
  }
  try {
    await problemLinks.assertReadable({ problemIds, actor });
  } catch (error) {
    return {
      ok: false,
      error: `The service account may not read every problem to link: ${extractErrorMessage(error)}`,
    };
  }
  return { ok: true, links: problemLinks, actor };
}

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
   * Distributed event bus used to emit the `incident.incident.*` and
   * `core.resource.*` lifecycle hooks after an automation-driven mutation. Automations mutate incidents WITHOUT
   * going through the RPC router, so without this an automation resolving an
   * override-bearing incident would never notify SLO downtime reconciliation and
   * the incident-sourced downtime event would leak open. Undefined in tests.
   */
  eventBus?: EventBus;
  /**
   * The `incident.incident` problem link handle. `incident.create` links its
   * `fromProblemIds` through it. Undefined in tests that do not link problems
   * (a step with problem ids then fails before creating anything).
   */
  problemLinks?: ProblemLinkHandle;
  /**
   * Resolve the automation's `runAs` service account to its live principal
   * (rules + teams). Problem reads are checked with it.
   */
  resolveRunPrincipal?: (args: { runAs: string }) => Promise<AuthUser | undefined>;
  /**
   * What follows a committed write: caches, open pages and followers, the same
   * as for a person's change. Undefined in tests that only look at the write.
   */
  aftermath?: IncidentAftermath;
}

/**
 * Whether the service account may open an incident about the step's systems:
 * the gate of the RPC `createIncident`.
 */
const createProblems = ({
  runAsAccess,
  systemIds,
}: {
  runAsAccess: RunAsAccess | undefined;
  systemIds: readonly string[];
}): Promise<string[]> =>
  runAsProblems({
    runAsAccess,
    requires: [
      {
        rule: incidentAccess.incident.operate,
        parentType: catalogResourceTypes.system,
        ids: systemIds,
        creates: true,
      },
    ],
  });

/** Whether the service account may act on (`operate`) or see one incident. */
const incidentProblems = ({
  runAsAccess,
  incidentId,
  level = "operate",
}: {
  runAsAccess: RunAsAccess | undefined;
  incidentId: string;
  level?: "read" | "operate";
}): Promise<string[]> =>
  runAsProblems({
    runAsAccess,
    requires: [{ rule: incidentAccess.incident[level], ids: [incidentId] }],
  });

export function createIncidentActions(
  deps: IncidentActionDeps,
): DefinedAction[] {
  const {
    service,
    getIncidentEntity,
    eventBus,
    problemLinks,
    resolveRunPrincipal,
    aftermath,
  } = deps;
  const emitHook = emitHookOf({ eventBus });

  /**
   * Run the follow-up of a committed write. The write stands whatever happens
   * here: a failed step would be retried and write a second time.
   */
  const follow = async ({
    logger,
    incidentId,
    run,
  }: {
    logger: Logger;
    incidentId: string;
    run: (aftermath: IncidentAftermath) => Promise<void>;
  }): Promise<void> => {
    if (!aftermath) return;
    try {
      await run(aftermath);
    } catch (error) {
      logger.warn(
        `Incident ${incidentId} was saved, but not everybody could be told: ${extractErrorMessage(error)}`,
      );
    }
  };

  /**
   * Link the authorized problems to the incident the step created or reused,
   * with ONE internal update naming them (problem details never go public).
   */
  const linkStepProblems = async ({
    authorized,
    incident,
    problemIds,
    reused,
    logger,
  }: {
    logger: Logger;
    authorized: { links: ProblemLinkHandle; actor: AuthUser } | undefined;
    incident: IncidentWithSystems;
    problemIds: string[];
    reused: boolean;
  }): Promise<number> => {
    if (!authorized || problemIds.length === 0) return 0;
    const linked = await linkProblemsToIncident({
      links: authorized.links,
      service,
      incident,
      problemIds,
      actor: authorized.actor,
      verb: reused ? "linked" : "opened",
      userId: undefined,
      // The internal timeline entry is an update of the incident, recorded in
      // that write's transaction.
      inTransaction: announceInTransaction({
        emitHook,
        event: "updated",
        extra: ["updates"],
      }),
    });
    if (linked > 0) {
      await follow({
        logger,
        incidentId: incident.id,
        run: (after) =>
          after.changed({ before: undefined, incident, extra: ["updates"] }),
      });
    }
    return linked;
  };

  /**
   * The hook an automation's timeline write (an update with or without a
   * status change) runs in its own transaction: an `updated` of the incident
   * with `updates` (and `status` when it moved), or `resolved` on a transition
   * to resolved.
   */
  const timelineWriteHook = ({
    before,
  }: {
    before: Awaited<ReturnType<typeof service.getIncident>>;
  }) =>
    announceInTransaction({
      emitHook,
      event: "updated",
      before,
      extra: ["updates"],
    });

  const createAction = defineAction({
    id: "create",
    label: "Create incident",
    description: "Open a new incident affecting one or more systems",
    category: "Incidents",
    icon: "CircleExclamationPoint",
    config: new Versioned({
      version: 1,
      schema: incidentCreateConfigSchema,
    }),
    produces: incidentArtifactType,
    // Reads the systems (as the service account) and, with dedupe, the open
    // incident. Writes nothing and emits no lifecycle event.
    dryRun: async ({ config, rpcClient, runAs, runAsAccess }) => {
      const problems = await createProblems({
        runAsAccess,
        systemIds: config.systemIds,
      });
      if (problems.length > 0) return dryRunProblems({ problems });
      // Problems to link are checked first with the acting principal, exactly
      // like the real run, so a refused link is reported before anything else.
      const problemIds = planProblemIds({ config });
      if (problemIds.length > 0) {
        const authorized = await authorizeProblemLinks({
          problemIds,
          runAs,
          problemLinks,
          resolveRunPrincipal,
        });
        if (!authorized.ok) problems.push(authorized.error);
      }
      const catalog = rpcClient.forPlugin(CatalogApi);
      for (const systemId of config.systemIds) {
        const system = await catalog
          .getSystem({ systemId })
          .catch(() => null);
        if (!system) {
          // Said once: the sentence names no system.
          problems.push(
            "One of the chosen systems was not found or the service account may not read it.",
          );
          break;
        }
      }
      if (problems.length > 0) return dryRunProblems({ problems });
      const createInput = planIncidentCreate({ config });
      if (config.dedupe_open_for_system) {
        const open = await service.findActiveIncidentForSystem(
          config.systemIds[0]!,
        );
        if (open) {
          const hidden = await incidentProblems({
            runAsAccess,
            incidentId: open.id,
            level: problemIds.length > 0 ? "operate" : "read",
          });
          if (hidden.length > 0) return dryRunProblems({ problems: hidden });
          return dryRunPlan({
            summary: `Would reuse the already-open incident "${open.title}" instead of opening a new one${linkSummary({ problemIds })}.`,
            payload: { reuse: true, incidentId: open.id, status: open.status, problemIds },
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
        summary: `Would open a ${config.severity} incident "${config.title}" on ${config.systemIds.length} system(s)${linkSummary({ problemIds })}.`,
        payload: { reuse: false, incident: createInput, problemIds },
      });
    },
    execute: async ({ config, logger, runId, runAs, runAsAccess }) => {
      const refused = refusedBy({
        problems: await createProblems({
          runAsAccess,
          systemIds: config.systemIds,
        }),
      });
      if (refused) return refused;
      const createInput = planIncidentCreate({ config });
      const handle = getIncidentEntity?.();

      // Problems to link: the acting principal must read every one BEFORE the
      // incident is written (as the RPC does), so a refused step creates nothing.
      const problemIds = planProblemIds({ config });
      let authorized: { links: ProblemLinkHandle; actor: AuthUser } | undefined;
      if (problemIds.length > 0) {
        const verdict = await authorizeProblemLinks({
          problemIds,
          runAs,
          problemLinks,
          resolveRunPrincipal,
        });
        if (!verdict.ok) return { ok: false, error: verdict.error };
        authorized = verdict;
      }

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
            // Only a real create runs this; a REUSE writes nothing and so
            // records nothing.
            {
              inTransaction: announceInTransaction({
                emitHook,
                event: "created",
              }),
            },
          );
        if (reused) {
          // The open incident can be one the service account may not see: its
          // facts then stay out of the run, and nothing is linked to it.
          const hidden = refusedBy({
            problems: await incidentProblems({
              runAsAccess,
              incidentId: incident.id,
              level: problemIds.length > 0 ? "operate" : "read",
            }),
          });
          if (hidden) return hidden;
          logger.info(
            `Automation reused open incident ${incident.id} for system ${config.systemIds[0]} (dedupe)`,
          );
        } else {
          logger.info(`Automation created incident ${incident.id}`);
          await follow({
            logger,
            incidentId: incident.id,
            run: (after) =>
              after.created({ incident, message: config.initialMessage }),
          });
        }
        await linkStepProblems({ logger, authorized, incident, problemIds, reused });
        return {
          ok: true,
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
          incident = await service.createIncident(
            createInput,
            undefined,
            newId,
            {
              inTransaction: announceInTransaction({
                emitHook,
                event: "created",
              }),
            },
          );
          return toIncidentEntityState(incident);
        },
      });
      logger.info(`Automation created incident ${incident.id}`);
      await follow({
        logger,
        incidentId: incident.id,
        run: (after) =>
          after.created({ incident, message: config.initialMessage }),
      });
      await linkStepProblems({
        logger,
        authorized,
        incident,
        problemIds,
        reused: false,
      });
      return {
        ok: true,
        externalId: incident.id,
        artifact: {
          incidentId: incident.id,
          status: incident.status,
          severity: incident.severity,
          systemIds: incident.systemIds,
        },
      };
    },
  });

  const resolveAction = defineAction({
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
    dryRun: async ({ config, consumedArtifacts, runAsAccess }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) return dryRunProblems({ problems: [`${NO_INCIDENT_ERROR}.`] });
      const denied = await incidentProblems({ runAsAccess, incidentId });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const incident = await service.getIncident(incidentId);
      if (!incident) {
        return dryRunProblems({ problems: [noLongerExistsText({ thing: "incident" })] });
      }
      return dryRunPlan({
        summary:
          incident.status === "resolved"
            ? `Incident "${incident.title}" is already resolved; resolving it again changes nothing.`
            : `Would resolve incident "${incident.title}".`,
        payload: {
          incidentId,
          before: { status: incident.status },
          after: { status: "resolved" },
          message: config.message,
        },
        externalId: incidentId,
      });
    },
    execute: async ({ config, consumedArtifacts, logger, runId, runAsAccess }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) {
        return {
          ok: false,
          error: NO_INCIDENT_ERROR,
        };
      }
      const refused = refusedBy({
        problems: await incidentProblems({ runAsAccess, incidentId }),
      });
      if (refused) return refused;
      // Guard existence BEFORE the driven write so `apply` never throws on a
      // missing incident (a graceful action failure, not a run error).
      const before = await service.getIncident(incidentId);
      if (!before) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "incident" }),
        };
      }
      // 6(a): route the resolve through the reactive `incident` entity (like
      // the RPC router) so the status flip appends an `entity_transitions` row,
      // emits `ENTITY_CHANGED` (waking any `wait_until`), and fires the
      // `incident.resolved` deriver. `apply` performs the REAL resolve and
      // re-reads the post-write state inside the mutate window. `opts.runId`
      // masks any run-resolved secret that lands in the reactive state.
      const captured: {
        outcome: NonNullable<
          Awaited<ReturnType<typeof service.resolveIncident>>
        > | null;
      } = { outcome: null };
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId,
        opts: { runId },
        apply: async () => {
          // A resolve clears any active health override, so SLO must close the
          // incident-forced downtime: the event is recorded in the resolve's
          // own transaction (a resolve always writes a timeline entry).
          const resolved = await service.resolveIncident(
            incidentId,
            config.message,
            undefined,
            { inTransaction: timelineWriteHook({ before }) },
          );
          if (!resolved) {
            throw new Error(noLongerExistsText({ thing: "incident" }), {
              cause: { incidentId },
            });
          }
          captured.outcome = resolved;
          return toIncidentEntityState(resolved.incident);
        },
      });
      if (!captured.outcome) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "incident" }),
        };
      }
      const { incident, resolved } = captured.outcome;
      // Already resolved: nothing was written, so nobody is told again.
      if (!resolved) return { ok: true, externalId: incident.id };
      logger.info(`Automation resolved incident ${incident.id}`);
      await follow({
        logger,
        incidentId,
        run: (after) =>
          after.changed({
            before,
            incident,
            extra: ["updates"],
            verb: "resolved",
            message: config.message,
          }),
      });
      return {
        ok: true,
        externalId: incident.id,
      };
    },
  });

  const addUpdateAction = defineAction({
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
    dryRun: async ({ config, consumedArtifacts, runAsAccess }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) return dryRunProblems({ problems: [`${NO_INCIDENT_ERROR}.`] });
      const denied = await incidentProblems({ runAsAccess, incidentId });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const incident = await service.getIncident(incidentId);
      if (!incident) {
        return dryRunProblems({ problems: [noLongerExistsText({ thing: "incident" })] });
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
    execute: async ({ config, consumedArtifacts, logger, runId, runAsAccess }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) {
        return {
          ok: false,
          error: NO_INCIDENT_ERROR,
        };
      }
      const refused = refusedBy({
        problems: await incidentProblems({ runAsAccess, incidentId }),
      });
      if (refused) return refused;
      // 6(a): route the update through the reactive `incident` entity (like the
      // RPC router). `apply` posts the update row + (optionally) flips status,
      // then re-reads the post-write reactive state. When `statusChange` flips
      // the status to resolved the deriver fires `incident.resolved`; any other
      // status change fires `incident.updated`; an update with no status change
      // is a no-op diff (no event). `opts.runId` masks run-resolved secrets.
      const before = await service.getIncident(incidentId);
      const captured: {
        update: Awaited<ReturnType<typeof service.addUpdate>> | null;
        incident: Awaited<ReturnType<typeof service.getIncident>>;
      } = { update: null, incident: undefined };
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId,
        opts: { runId },
        apply: async () => {
          // Only a status-changing update is a lifecycle mutation SLO cares
          // about; a change to resolved clears any override. The event is
          // recorded in the update's own transaction.
          captured.update = await service.addUpdate(
            {
              incidentId,
              message: config.message,
              statusChange: config.statusChange,
            },
            undefined,
            { inTransaction: timelineWriteHook({ before }) },
          );
          const incident = await service.getIncident(incidentId);
          if (!incident) {
            throw new Error(noLongerExistsText({ thing: "incident" }), {
              cause: { incidentId },
            });
          }
          captured.incident = incident;
          return toIncidentEntityState(incident);
        },
      });
      const { update, incident } = captured;
      if (!update || !incident) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "incident" }),
        };
      }
      logger.info(
        `Automation added update ${update.id} to incident ${incidentId}`,
      );
      await follow({
        logger,
        incidentId,
        run: (after) =>
          after.changed({
            before,
            incident,
            extra: ["updates"],
            verb: timelineVerb({
              previousStatus: before?.status,
              statusChange: config.statusChange,
            }),
            message: config.message,
          }),
      });
      return {
        ok: true,
        externalId: update.id,
      };
    },
  });

  const updateStatusAction = defineAction({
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
    dryRun: async ({ config, consumedArtifacts, runAsAccess }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) return dryRunProblems({ problems: [`${NO_INCIDENT_ERROR}.`] });
      const denied = await incidentProblems({ runAsAccess, incidentId });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const incident = await service.getIncident(incidentId);
      if (!incident) {
        return dryRunProblems({ problems: [noLongerExistsText({ thing: "incident" })] });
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
    execute: async ({ config, consumedArtifacts, logger, runId, runAsAccess }) => {
      const incidentId = resolveIncidentId(config.incidentId, consumedArtifacts);
      if (!incidentId) {
        return {
          ok: false,
          error: NO_INCIDENT_ERROR,
        };
      }
      const refused = refusedBy({
        problems: await incidentProblems({ runAsAccess, incidentId }),
      });
      if (refused) return refused;
      // 6(a): route the status flip through the reactive `incident` entity
      // (like the RPC router) so it appends an `entity_transitions` row, emits
      // `ENTITY_CHANGED` (waking any `wait_until`), and fires `incident.resolved`
      // (→ resolved) or `incident.updated`. `apply` performs the REAL write +
      // re-reads post-write state. `opts.runId` masks run-resolved secrets.
      const before = await service.getIncident(incidentId);
      const captured: {
        update: Awaited<ReturnType<typeof service.addUpdate>> | null;
        incident: Awaited<ReturnType<typeof service.getIncident>>;
      } = { update: null, incident: undefined };
      await writeIncidentEntity({
        handle: getIncidentEntity?.(),
        incidentId,
        opts: { runId },
        apply: async () => {
          // A status flip is a lifecycle mutation; a flip to resolved clears
          // any override, so SLO must reconcile. Recorded in the update's own
          // transaction.
          captured.update = await service.addUpdate(
            {
              incidentId,
              message: planStatusMessage({ config }),
              statusChange: config.status,
            },
            undefined,
            { inTransaction: timelineWriteHook({ before }) },
          );
          const incident = await service.getIncident(incidentId);
          if (!incident) {
            throw new Error(noLongerExistsText({ thing: "incident" }), {
              cause: { incidentId },
            });
          }
          captured.incident = incident;
          return toIncidentEntityState(incident);
        },
      });
      const { update, incident } = captured;
      if (!update || !incident) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "incident" }),
        };
      }
      logger.info(
        `Automation set incident ${incidentId} status → ${config.status}`,
      );
      await follow({
        logger,
        incidentId,
        run: (after) =>
          after.changed({
            before,
            incident,
            extra: ["updates"],
            verb: timelineVerb({
              previousStatus: before?.status,
              statusChange: config.status,
            }),
            message: planStatusMessage({ config }),
          }),
      });
      return {
        ok: true,
        externalId: update.id,
      };
    },
  });

  return [createAction, resolveAction, addUpdateAction, updateStatusAction];
}
