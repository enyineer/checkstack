/**
 * Maintenance actions registered with the Automation Platform.
 *
 * The `maintenance.created` / `maintenance.updated` entry points used to be
 * hook-backed triggers re-exposing `maintenanceHooks`. Phase 4 (reactive
 * automation engine §10.2) migrated the maintenance domain onto the entity
 * state machine, and the domain is now a Model-B PLUGIN-BACKED entity: the
 * `maintenances` table IS the current-state storage. The triggers + their
 * hooks are removed, and the same qualified trigger event ids are derived
 * from `maintenance` entity changes (see `./entity.ts`). Mutation actions
 * therefore drive the REAL write through `handle.mutate` (the write runs
 * inside `apply`) instead of emitting a hook; the deriver re-fires the
 * equivalent trigger events for downstream automations.
 *
 * Actions wrap `MaintenanceService` for `create`, `update`, and
 * `add_update`, plus two "system-shaped" actions:
 *
 *   - `set_system`: schedule a maintenance window that starts now and
 *     covers a single system, for a given duration. The convenient
 *     "park this system for an hour" operation.
 *   - `clear_system`: close every active/scheduled maintenance that
 *     covers a given system. The convenient "let it back into rotation
 *     even if maintenance was over-scheduled" operation.
 */
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { entityRef, entityRefArray } from "@checkstack/automation-common";
import { z } from "zod";
import {
  catalogAccess,
  catalogResourceTypes,
  CatalogApi,
} from "@checkstack/catalog-common";
import type { DefinedAction, EntityHandle, RunAsAccess, RunAsRequirement } from "@checkstack/automation-backend-api";
import { defineAction, defineTrigger, dryRunPlan, dryRunProblems, defineEntityTrigger, refusedBy, runAsProblems } from "@checkstack/automation-backend-api";
import {
  SYSTEM_ACTOR,
  configBoolean,
  configNumber,
  configString,
  Versioned,
  extractErrorMessage,
  withConfigMeta,
  type Logger,
  type PlainConfigMeta,
  noLongerExistsText,
  unknownName,
  countLabel,
} from "@checkstack/common";
import {
  MAINTENANCE_STATUS_LABELS,
  MaintenanceStatusEnum,
  type MaintenanceStatus,
  maintenanceAccess,
  maintenanceHooks,
  MaintenanceWindowEndedPayloadSchema,
  MaintenanceWindowEventPayloadSchema,
  maintenanceResourceTypes,
} from "@checkstack/maintenance-common";

import type { ActionExecutionContext, ActionRunScope, EntityMutationOpts } from "@checkstack/automation-backend-api";
import { timelineVerb, type MaintenanceAftermath } from "./aftermath";
import type { MaintenanceService } from "./service";
import {
  maintenanceChangeToPayload,
  maintenanceEntity,
  readMaintenanceEntityState,
  writeMaintenanceEntity,
  type MaintenanceEntityState,
} from "./entity";

// ─── Triggers ──────────────────────────────────────────────────────────
//
// These two triggers are ENTITY-DRIVEN: declared on the `maintenance` entity
// and fired by its changes (`maintenance.created` on a create,
// `maintenance.updated` on any other change; a delete fires nothing). The
// runtime `trigger.payload` matches these schemas via the
// `maintenanceChangeToPayload` mapper the entity declares.
//
// The reactive `maintenance` entity state is `{ status, systemIds, startAt,
// endAt }`. The descriptive fields the old hook carried (`title`,
// `description`) are NOT derivable from an entity change, so they are OMITTED
// from the entity-driven payload; the schemas declare only what the mapper
// produces.
const maintenanceCreatedPayloadSchema = z.object({
  maintenanceId: z.string(),
  status: MaintenanceStatusEnum,
  systemIds: entityRefArray("catalog.system"),
  startAt: z.string(),
  endAt: z.string(),
});

const maintenanceUpdatedPayloadSchema = z.object({
  maintenanceId: z.string(),
  status: MaintenanceStatusEnum,
  systemIds: entityRefArray("catalog.system"),
  startAt: z.string(),
  endAt: z.string(),
});

export const maintenanceCreatedTrigger = defineEntityTrigger({
  entity: maintenanceEntity,
  id: "created",
  label: "Maintenance created",
  description: "Fires when a new maintenance window is scheduled",
  category: "Maintenance",
  icon: "Wrench",
  payloadSchema: maintenanceCreatedPayloadSchema,
  toPayload: maintenanceChangeToPayload,
  contextKey: ({ payload: p }) => p.maintenanceId,
  when: (changed) => changed.prev === null && changed.next !== null,
});

export const maintenanceUpdatedTrigger = defineEntityTrigger({
  entity: maintenanceEntity,
  id: "updated",
  label: "Maintenance updated",
  description:
    "Fires when a maintenance window's status, schedule, or affected systems change",
  category: "Maintenance",
  icon: "Wrench",
  payloadSchema: maintenanceUpdatedPayloadSchema,
  toPayload: maintenanceChangeToPayload,
  contextKey: ({ payload: p }) => p.maintenanceId,
  when: (changed) => changed.prev !== null && changed.next !== null,
});

// The window moments are HOOK-backed: `maintenance.window.started|ended` fire
// once per cluster from the code that flips the stored status (the scheduled
// job, a manual close, a status update), so they are the source of truth for
// "the window began / ended". The entity-driven `created` / `updated` triggers
// above report record changes; the outcomes "Maintenance starts" / "ends"
// (see ./automation-outcomes.ts) are the target-based, no-code view of the same
// moments. `systemIds` is marked as a system reference so a run gets a subject.
const windowStartedPayloadSchema = MaintenanceWindowEventPayloadSchema.extend({
  systemIds: entityRefArray("catalog.system"),
});

const windowEndedPayloadSchema = MaintenanceWindowEndedPayloadSchema.extend({
  systemIds: entityRefArray("catalog.system"),
});

/** The window itself, like the entity-driven triggers, and its systems. */
const windowReads = ({
  payload: p,
}: {
  payload: { maintenanceId: string; systemIds: string[] };
}): RunAsRequirement[] => [
  { rule: maintenanceAccess.maintenance.read, ids: [p.maintenanceId] },
  { rule: catalogAccess.system.read, ids: p.systemIds },
];

export const maintenanceWindowStartedTrigger = defineTrigger({
  id: "window_started",
  label: "Maintenance window started",
  description:
    "Fires once when a maintenance window goes in progress (its scheduled start, or a person starting it early)",
  category: "Maintenance",
  icon: "Wrench",
  payloadSchema: windowStartedPayloadSchema,
  hook: maintenanceHooks.windowStarted,
  reads: windowReads,
  contextKey: ({ payload: p }) => p.maintenanceId,
  contextKeyLabel: "maintenance",
});

export const maintenanceWindowEndedTrigger = defineTrigger({
  id: "window_ended",
  label: "Maintenance window ended",
  description:
    "Fires once when a maintenance window ends: its scheduled end, or it was closed, canceled or moved to a later start while running. `endedEarly` tells whether it ended before its scheduled end",
  category: "Maintenance",
  icon: "CalendarCheck",
  payloadSchema: windowEndedPayloadSchema,
  hook: maintenanceHooks.windowEnded,
  reads: windowReads,
  contextKey: ({ payload: p }) => p.maintenanceId,
  contextKeyLabel: "maintenance",
});

/** The hook-backed window triggers, in declaration order. */
export const maintenanceWindowTriggers = [
  maintenanceWindowStartedTrigger,
  maintenanceWindowEndedTrigger,
];

/** The triggers the `maintenance` entity fires, in declaration order. */
export const maintenanceTriggers = [
  maintenanceCreatedTrigger,
  maintenanceUpdatedTrigger,
];

/**
 * Mutation opts for an action-originated entity write: the run id (so
 * run-secret masking applies to the persisted state — reactive automation
 * engine §3.5) + the run's actor (so the derived change event carries the
 * same actor the firing trigger had).
 */
function mutationOpts(args: {
  runId: string;
  scope?: ActionRunScope;
}): EntityMutationOpts {
  return {
    runId: args.runId,
    actor: args.scope?.trigger.actor ?? SYSTEM_ACTOR,
  };
}

// ─── Action configs ────────────────────────────────────────────────────

type FieldHelp = NonNullable<PlainConfigMeta["x-help"]>;

/** A system picker (with template fallback) for maintenance targets. */
const systemIdField = ({ help }: { help?: FieldHelp } = {}) =>
  configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    ...(help ? { "x-help": help } : {}),
  }).max(200);

const SYSTEMS_HELP: FieldHelp = {
  summary: "The systems under maintenance. Add at least one.",
  details:
    "Each row is one system: pick it or use a template such as {{ trigger.payload.systemId }}. A single row cannot hold a list of ids.",
};

const TIMESTAMP_HELP: FieldHelp = {
  summary: "A date and time in ISO 8601 format with a timezone.",
  details:
    "Write the offset or Z for UTC; a time without one is read in the server's timezone. A template can take the time from the event.",
  example: "2026-07-01T22:00:00Z",
};

const SUPPRESS_HELP: FieldHelp = {
  summary: "Stop health-change alerts for these systems during the window.",
  details:
    "Planned work makes checks fail on purpose, so this avoids alerting people about it. Alerts resume when the window ends.",
};

const maintenanceIdField = configString({
  "x-resource": { type: maintenanceResourceTypes.maintenance, action: "read" },
  "x-help": {
    summary: "The maintenance window to change.",
    details:
      "Pick one, or use a template to change the window an earlier step created or the event is about.",
    example: "{{ artifacts.plan.window.maintenanceId }}",
  },
})
  .min(1)
  .max(200)
  .describe("The maintenance to change")
  .meta({ title: "Maintenance" });

const createConfigSchema = z.object({
  title: z.string().min(1).max(200).describe("Maintenance title shown on the status page"),
  description: z.string().max(10_000).optional().describe("What is being done and what is affected"),
  systemIds: withConfigMeta(
    {
      schema: z
        .array(systemIdField().describe("A system in maintenance"))
        .min(1)
        .max(500),
      meta: { "x-help": SYSTEMS_HELP },
    },
  )
    .describe("The systems under maintenance")
    .meta({ title: "Systems" }),
  startAt: configString({ "x-help": TIMESTAMP_HELP })
    .max(64)
    .describe("ISO timestamp when the window starts"),
  endAt: configString({
    "x-help": {
      ...TIMESTAMP_HELP,
      details: `${TIMESTAMP_HELP.details} It must be after the start.`,
    },
  })
    .max(64)
    .describe("ISO timestamp when the window ends"),
  suppressNotifications: configBoolean({ "x-help": SUPPRESS_HELP })
    .optional()
    .default(false)
    .describe("Silence health-change notifications for these systems during the window"),
});

const updateConfigSchema = z.object({
  maintenanceId: maintenanceIdField,
  title: z.string().max(200).optional().describe("New title (leave empty to keep)"),
  description: z.string().max(10_000).optional().describe("New description (leave empty to keep)"),
  systemIds: withConfigMeta(
    {
      schema: z.array(systemIdField().describe("A system in maintenance")).max(500),
      meta: {
        "x-help": {
          summary: "Replaces the whole list of systems. Leave empty to keep it.",
          details:
            "The list you enter is the new full list, so include the systems that should stay in maintenance too.",
        },
      },
    },
  )
    .optional()
    .describe("Replace the affected systems (leave empty to keep)")
    .meta({ title: "Systems" }),
  startAt: configString({ "x-help": TIMESTAMP_HELP })
    .max(64)
    .optional()
    .describe("New start, ISO timestamp (leave empty to keep)"),
  endAt: configString({ "x-help": TIMESTAMP_HELP })
    .max(64)
    .optional()
    .describe("New end, ISO timestamp (leave empty to keep)"),
  suppressNotifications: configBoolean({ "x-help": SUPPRESS_HELP })
    .optional()
    .describe("Silence health-change notifications for these systems during the window"),
});

const addUpdateConfigSchema = z.object({
  maintenanceId: maintenanceIdField,
  message: configString({
    "x-help": {
      summary: "The text of the timeline update readers see on the status page.",
      example: "Database migration is 50% done; still on schedule.",
    },
  })
    .min(1)
    .max(10_000)
    .describe("The update to post on the maintenance timeline"),
  statusChange: withConfigMeta(
    {
      schema: MaintenanceStatusEnum.describe(
        "Optionally move the maintenance to this status with the update",
      ),
      meta: {
        "x-enum-labels": MAINTENANCE_STATUS_LABELS,
        "x-help": {
          summary: "Also move the window to this status. Leave empty to keep the current one.",
          details:
            "in_progress starts it now, completed ends it early and cancelled calls it off.",
          example: "completed",
        },
      },
    },
  ).optional(),
});

const setSystemConfigSchema = z.object({
  systemId: systemIdField({
    help: {
      summary: "The system to put into maintenance from now on.",
      details: "Pick a system or use a template to park the system from the event.",
      example: "{{ trigger.payload.systemId }}",
    },
  })
    .min(1)
    .describe("The system to put into maintenance")
    .meta({ title: "System" }),
  title: z.string().max(200).optional().describe("Maintenance title (a generic one is used if empty)"),
  description: z.string().max(10_000).optional().describe("What is being done"),
  durationMinutes: configNumber({
    "x-duration": { storedAs: "min", presets: ["30m", "1h", "4h", "1d"], min: "1m", max: "30d" },
    "x-help": {
      summary: "How long the window lasts, starting now.",
      details:
        "Give a safe upper bound: the window ends by itself, and a clear-maintenance step can end it earlier.",
      example: "60",
    },
  })
    .int()
    .min(1)
    .max(30 * 24 * 60)
    .describe("Window length in minutes (1 min – 30 days)"),
  suppressNotifications: configBoolean({ "x-help": SUPPRESS_HELP })
    .optional()
    .default(false)
    .describe("Silence health-change notifications for the system during the window"),
});

const clearSystemConfigSchema = z.object({
  systemId: systemIdField({
    help: {
      summary: "The system to take out of maintenance.",
      details:
        "Every active or scheduled window that covers this system is closed, including ones people created by hand.",
      example: "{{ trigger.payload.systemId }}",
    },
  })
    .min(1)
    .describe("The system whose active maintenance to end")
    .meta({ title: "System" }),
  message: z
    .string()
    .max(10_000)
    .optional()
    .describe(
      "Note appended to the maintenance update log; defaults to a generic 'cleared by automation' message",
    ),
});

// ─── Artifact ──────────────────────────────────────────────────────────

const maintenanceArtifactSchema = z.object({
  maintenanceId: z.string(),
  status: MaintenanceStatusEnum,
  systemIds: entityRefArray("catalog.system"),
  startAt: z.string(),
  endAt: z.string(),
});

export type MaintenanceArtifact = z.infer<typeof maintenanceArtifactSchema>;

export const maintenanceArtifactType = defineArtifactType({
  id: "window",
  label: "Maintenance window",
  description: "Maintenance row touched (created/updated/closed) by an automation",
  schema: maintenanceArtifactSchema,
  // Open while the window is: it closes when the window completes, is
  // cancelled or is deleted.
  closesWhen: {
    entity: maintenanceEntity,
    idField: "maintenanceId",
    description: "when the maintenance window completes, is canceled or is deleted",
    isClosed: (state) =>
      state === null || state.status === "completed" || state.status === "cancelled",
  },
});

const clearedWindowsArtifactSchema = z.object({
  systemId: entityRef("catalog.system"),
  closedMaintenanceIds: z
    .array(z.string())
    .describe("Ids of the maintenance windows this step closed"),
});

/**
 * What `clear_system` produces: the system it cleared and every window it
 * closed. A separate type from {@link maintenanceArtifactType} because one
 * step can close several windows (or none), so it has no single window shape.
 */
export const clearedWindowsArtifactType = defineArtifactType({
  id: "cleared_windows",
  label: "Cleared maintenance windows",
  description: "The maintenance windows a clear-system step closed for one system",
  schema: clearedWindowsArtifactSchema,
});

// ─── Action factory ────────────────────────────────────────────────────

export interface MaintenanceActionDeps {
  service: MaintenanceService;
  /**
   * Reactive `maintenance` entity handle (PLUGIN-BACKED, §10.2). Driving a
   * window's write through `handle.mutate` (the REAL write runs inside
   * `apply`, instead of emitting the old `maintenance.created`/`.updated`
   * hooks) is what re-fires the equivalent trigger events for downstream
   * automations via the change-deriver.
   */
  entityHandle: EntityHandle<MaintenanceEntityState>;
  /**
   * Override for `Date.now()`. Only used by `set_system` to compute
   * `endAt = now + durationMinutes`. Tests inject a fixed clock; the
   * default uses the real wall clock.
   */
  now?: () => Date;
  /**
   * What follows a committed write: caches, open pages and followers, the same
   * as for a person's change. Undefined in tests that only look at the write.
   */
  aftermath?: MaintenanceAftermath;
}

/**
 * What the service account needs to put `systemIds` into maintenance: the gate
 * of the RPC `createMaintenance`.
 */
const aboutSystems = (systemIds: readonly string[]): RunAsRequirement => ({
  rule: maintenanceAccess.maintenance.manage,
  parentType: catalogResourceTypes.system,
  ids: systemIds,
  creates: true,
});

const onWindow = ({
  id,
  level,
}: {
  id: string;
  level: "operate" | "manage";
}): RunAsRequirement => ({
  rule: maintenanceAccess.maintenance[level],
  ids: [id],
});

/** Why the service account may not clear a system's windows (empty: it may). */
async function clearProblems({
  runAsAccess,
  systemId,
  windows,
}: {
  runAsAccess: RunAsAccess | undefined;
  systemId: string;
  windows: readonly { id: string }[];
}): Promise<string[]> {
  const rule = maintenanceAccess.maintenance.operate;
  const onSystem = await runAsProblems({
    runAsAccess,
    requires: [
      { rule, parentType: catalogResourceTypes.system, ids: [systemId] },
    ],
  });
  if (onSystem.length > 0) return onSystem;
  // A window can cover other systems too, so each one is checked itself.
  return runAsProblems({
    runAsAccess,
    requires: [{ rule, ids: windows.map((window) => window.id) }],
  });
}

function toArtifact(maint: {
  id: string;
  status: MaintenanceStatus;
  systemIds: string[];
  startAt: Date | string;
  endAt: Date | string;
}): MaintenanceArtifact {
  return {
    maintenanceId: maint.id,
    status: maint.status,
    systemIds: maint.systemIds,
    startAt:
      maint.startAt instanceof Date ? maint.startAt.toISOString() : maint.startAt,
    endAt: maint.endAt instanceof Date ? maint.endAt.toISOString() : maint.endAt,
  };
}

type CreateConfig = z.infer<typeof createConfigSchema>;
type UpdateConfig = z.infer<typeof updateConfigSchema>;
type SetSystemConfig = z.infer<typeof setSystemConfigSchema>;

/** Parse an ISO timestamp from config; `undefined` when it is not a date. */
function parseDate(value: string | undefined): Date | undefined {
  if (value === undefined) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** The exact input handed to `service.createMaintenance` for `create`. */
export function planMaintenanceCreate({ config }: { config: CreateConfig }) {
  return {
    title: config.title,
    description: config.description,
    systemIds: config.systemIds,
    startAt: new Date(config.startAt),
    endAt: new Date(config.endAt),
    suppressNotifications: config.suppressNotifications,
  };
}

/** The exact input handed to `service.updateMaintenance` for `update`. */
export function planMaintenanceUpdate({ config }: { config: UpdateConfig }) {
  return {
    id: config.maintenanceId,
    title: config.title,
    description: config.description,
    systemIds: config.systemIds,
    startAt: config.startAt ? new Date(config.startAt) : undefined,
    endAt: config.endAt ? new Date(config.endAt) : undefined,
    suppressNotifications: config.suppressNotifications,
  };
}

/** The exact input handed to `service.createMaintenance` for `set_system`. */
export function planSetSystem({
  config,
  startAt,
  systemName,
}: {
  config: SetSystemConfig;
  startAt: Date;
  /** For the default title; left out when the system cannot be read. */
  systemName?: string;
}) {
  return {
    title:
      config.title ??
      (systemName ? `Automation maintenance (${systemName})` : "Automation maintenance"),
    description: config.description,
    systemIds: [config.systemId],
    startAt,
    endAt: new Date(startAt.getTime() + config.durationMinutes * 60_000),
    suppressNotifications: config.suppressNotifications,
  };
}

/** JSON-safe view of a planned input (dates as ISO strings). */
function serializePlan(plan: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(plan).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

/** The system's name, or `undefined` when it cannot be read. */
async function findSystemName({
  rpcClient,
  systemId,
}: {
  rpcClient: ActionExecutionContext["rpcClient"];
  systemId: string;
}): Promise<string | undefined> {
  const system = await rpcClient
    .forPlugin(CatalogApi)
    .getSystem({ systemId })
    .catch(() => null);
  return system?.name;
}

/** Problems for every system the service account cannot read. */
async function unknownSystemProblems({
  rpcClient,
  systemIds,
}: {
  rpcClient: ActionExecutionContext["rpcClient"];
  systemIds: string[];
}): Promise<string[]> {
  const catalog = rpcClient.forPlugin(CatalogApi);
  for (const systemId of systemIds) {
    const system = await catalog.getSystem({ systemId }).catch(() => null);
    if (!system) {
      // Said once: the sentence names no system.
      return ["One of the chosen systems was not found or the service account may not read it."];
    }
  }
  return [];
}

/** Problems with a window's start/end (unparseable or end not after start). */
function windowProblems({
  startAt,
  endAt,
}: {
  startAt: string | undefined;
  endAt: string | undefined;
}): string[] {
  const problems: string[] = [];
  const start = parseDate(startAt);
  const end = parseDate(endAt);
  if (startAt !== undefined && !start) problems.push(`startAt "${startAt}" is not a valid ISO timestamp.`);
  if (endAt !== undefined && !end) problems.push(`endAt "${endAt}" is not a valid ISO timestamp.`);
  if (start && end && end <= start) problems.push("endAt must be after startAt.");
  return problems;
}

/** Problems with attaching systems the window does not cover yet. */
const attachProblems = ({
  runAsAccess,
  previous,
  next,
}: {
  runAsAccess: RunAsAccess | undefined;
  previous: readonly string[];
  next: readonly string[] | undefined;
}) =>
  runAsProblems({
    runAsAccess,
    requires: [
      aboutSystems((next ?? []).filter((id) => !previous.includes(id))),
    ],
  });

export function createMaintenanceActions(
  deps: MaintenanceActionDeps,
): DefinedAction[] {
  const now = deps.now ?? (() => new Date());

  /**
   * Run the follow-up of a committed write. The write stands whatever happens
   * here: a failed step would be retried and write a second time.
   */
  const follow = async ({
    logger,
    maintenanceId,
    run,
  }: {
    logger: Logger;
    maintenanceId: string;
    run: (aftermath: MaintenanceAftermath) => Promise<void>;
  }): Promise<void> => {
    if (!deps.aftermath) return;
    try {
      await run(deps.aftermath);
    } catch (error) {
      logger.warn(
        `Maintenance ${maintenanceId} was saved, but not everybody could be told: ${extractErrorMessage(error)}`,
      );
    }
  };

  const createAction = defineAction({
    id: "create",
    label: "Schedule maintenance",
    description: "Schedule a new maintenance window",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: createConfigSchema }),
    produces: maintenanceArtifactType,
    // Validates the systems and the window, writes nothing.
    dryRun: async ({ config, rpcClient, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: [aboutSystems(config.systemIds)],
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const problems = [
        ...windowProblems({ startAt: config.startAt, endAt: config.endAt }),
        ...(await unknownSystemProblems({
          rpcClient,
          systemIds: config.systemIds,
        })),
      ];
      if (problems.length > 0) return dryRunProblems({ problems });
      return dryRunPlan({
        summary: `Would schedule maintenance "${config.title}" on ${config.systemIds.length} system(s) from ${config.startAt} to ${config.endAt}.`,
        payload: serializePlan(planMaintenanceCreate({ config })),
      });
    },
    execute: async ({ config, logger, runId, scope, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: [aboutSystems(config.systemIds)],
        }),
      });
      if (refused) return refused;
      // Drive the create through the reactive `maintenance` entity (§10.2):
      // the REAL write runs inside `apply` and the deriver fires
      // `maintenance.created`. The id is generated up front so the create's
      // `prev` snapshot reads the not-yet-existing row as absent.
      const maintenanceId = crypto.randomUUID();
      let created!: Awaited<ReturnType<typeof deps.service.createMaintenance>>;
      await writeMaintenanceEntity({
        handle: deps.entityHandle,
        maintenanceId,
        opts: mutationOpts({ runId, scope }),
        apply: async () => {
          created = await deps.service.createMaintenance(
            planMaintenanceCreate({ config }),
            maintenanceId,
          );
          return readMaintenanceEntityState({
            service: deps.service,
            written: created,
          });
        },
      });
      await follow({
        logger,
        maintenanceId: created.id,
        run: (after) => after.created({ maintenance: created }),
      });
      const artifact = toArtifact(created);
      logger.info(`Automation scheduled maintenance ${created.id}`);
      return {
        ok: true,
        externalId: created.id,
        artifact,
      };
    },
  });

  const updateAction = defineAction({
    id: "update",
    label: "Update maintenance",
    description: "Update an existing maintenance window's metadata or schedule",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: updateConfigSchema }),
    produces: maintenanceArtifactType,
    // Reads the window and shows the before/after of each changed field.
    dryRun: async ({ config, rpcClient, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: [onWindow({ id: config.maintenanceId, level: "manage" })],
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const existing = await deps.service.getMaintenance(config.maintenanceId);
      if (!existing) {
        return dryRunProblems({
          problems: [noLongerExistsText({ thing: "maintenance" })],
        });
      }
      const plan = serializePlan(planMaintenanceUpdate({ config }));
      const problems = [
        ...(await attachProblems({
          runAsAccess,
          previous: existing.systemIds,
          next: config.systemIds,
        })),
        ...windowProblems({ startAt: config.startAt, endAt: config.endAt }),
        ...(config.systemIds
          ? await unknownSystemProblems({
              rpcClient,
              systemIds: config.systemIds,
            })
          : []),
      ];
      if (problems.length > 0) return dryRunProblems({ problems });
      const current = serializePlan(existing) as Record<string, unknown>;
      const changes: Record<string, { before: unknown; after: unknown }> = {};
      for (const [field, after] of Object.entries(plan)) {
        if (field === "id" || after === undefined) continue;
        changes[field] = { before: current[field], after };
      }
      return dryRunPlan({
        summary:
          Object.keys(changes).length === 0
            ? `Maintenance "${existing.title}" would be left unchanged: no field is set.`
            : `Would update ${Object.keys(changes).join(", ")} on maintenance "${existing.title}".`,
        payload: { maintenanceId: config.maintenanceId, changes },
        externalId: config.maintenanceId,
      });
    },
    execute: async ({ config, logger, runId, scope, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: [onWindow({ id: config.maintenanceId, level: "manage" })],
        }),
      });
      if (refused) return refused;
      // Probe existence first so a missing window returns a clean failure
      // without driving an entity write (no `prev` to snapshot).
      const exists = await deps.service.getMaintenance(config.maintenanceId);
      if (!exists) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "maintenance" }),
        };
      }
      const unattachable = refusedBy({
        problems: await attachProblems({
          runAsAccess,
          previous: exists.systemIds,
          next: config.systemIds,
        }),
      });
      if (unattachable) return unattachable;
      // Drive the update through the reactive `maintenance` entity (§10.2);
      // the REAL write runs inside `apply` and the deriver fires
      // `maintenance.updated`.
      let updated!: NonNullable<
        Awaited<ReturnType<typeof deps.service.updateMaintenance>>
      >;
      await writeMaintenanceEntity({
        handle: deps.entityHandle,
        maintenanceId: config.maintenanceId,
        opts: mutationOpts({ runId, scope }),
        apply: async () => {
          const result = await deps.service.updateMaintenance(
            planMaintenanceUpdate({ config }),
          );
          if (!result) {
            throw new Error(noLongerExistsText({ thing: "maintenance" }), {
              cause: { maintenanceId: config.maintenanceId },
            });
          }
          updated = result;
          return readMaintenanceEntityState({
            service: deps.service,
            written: updated,
          });
        },
      });
      await follow({
        logger,
        maintenanceId: updated.id,
        run: (after) => after.changed({ before: exists, maintenance: updated }),
      });
      const artifact = toArtifact(updated);
      logger.info(`Automation updated maintenance ${updated.id}`);
      return { ok: true, externalId: updated.id, artifact };
    },
  });

  const addUpdateAction = defineAction({
    id: "add_update",
    label: "Add maintenance update",
    description: "Append a status-update note to a maintenance window",
    category: "Maintenance",
    icon: "MessageSquarePlus",
    config: new Versioned({ version: 1, schema: addUpdateConfigSchema }),
    produces: maintenanceArtifactType,
    dryRun: async ({ config, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: [onWindow({ id: config.maintenanceId, level: "operate" })],
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const existing = await deps.service.getMaintenance(config.maintenanceId);
      if (!existing) {
        return dryRunProblems({
          problems: [noLongerExistsText({ thing: "maintenance" })],
        });
      }
      return dryRunPlan({
        summary: config.statusChange
          ? `Would post an update on maintenance "${existing.title}" and move it from ${existing.status} to ${config.statusChange}.`
          : `Would post an update on maintenance "${existing.title}" (status stays ${existing.status}).`,
        payload: {
          maintenanceId: config.maintenanceId,
          message: config.message,
          statusChange: config.statusChange,
          before: { status: existing.status },
          after: { status: config.statusChange ?? existing.status },
        },
        externalId: config.maintenanceId,
      });
    },
    execute: async ({ config, logger, runId, scope, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: [onWindow({ id: config.maintenanceId, level: "operate" })],
        }),
      });
      if (refused) return refused;
      // The STORED status: the status a window reads as follows the clock.
      const before = await deps.service.getManyEntityStates([
        config.maintenanceId,
      ]);
      // Drive the update through the reactive `maintenance` entity (§10.2):
      // `apply` posts the update row + (optionally) flips status, then
      // re-reads the post-write state. The deriver fires `maintenance.updated`
      // purely from the entity diff (no diff → no event).
      let refreshed: Awaited<ReturnType<typeof deps.service.getMaintenance>>;
      let missing = false;
      await writeMaintenanceEntity({
        handle: deps.entityHandle,
        maintenanceId: config.maintenanceId,
        opts: mutationOpts({ runId, scope }),
        apply: async () => {
          await deps.service.addUpdate({
            maintenanceId: config.maintenanceId,
            message: config.message,
            statusChange: config.statusChange,
          });
          // Re-fetch so we surface the latest window state to the next step +
          // so the entity state matches the (now-updated) row.
          refreshed = await deps.service.getMaintenance(config.maintenanceId);
          if (!refreshed) {
            missing = true;
            throw new Error(
              noLongerExistsText({ thing: "maintenance" }),
            );
          }
          return readMaintenanceEntityState({
            service: deps.service,
            written: refreshed,
          });
        },
      }).catch((error) => {
        // The "vanished mid-write" case is a soft failure for the action, not
        // a thrown run error; rethrow anything else.
        if (!missing) throw error;
      });
      if (!refreshed) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "maintenance" }),
        };
      }
      const saved = refreshed;
      await follow({
        logger,
        maintenanceId: saved.id,
        run: (after) =>
          after.changed({
            maintenance: saved,
            action: config.statusChange === "completed" ? "closed" : "updated",
            verb: timelineVerb({
              previousStatus: before[config.maintenanceId]?.status,
              statusChange: config.statusChange,
            }),
            message: config.message,
          }),
      });
      const artifact = toArtifact(refreshed);
      logger.info(`Automation added update to maintenance ${refreshed.id}`);
      return { ok: true, externalId: refreshed.id, artifact };
    },
  });

  const setSystemAction = defineAction({
    id: "set_system",
    label: "Set system maintenance",
    description:
      "Schedule a maintenance window covering a single system, starting now and lasting `durationMinutes` minutes.",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: setSystemConfigSchema }),
    produces: maintenanceArtifactType,
    dryRun: async ({ config, rpcClient, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: [aboutSystems([config.systemId])],
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const problems = await unknownSystemProblems({
        rpcClient,
        systemIds: [config.systemId],
      });
      if (problems.length > 0) return dryRunProblems({ problems });
      const systemName = await findSystemName({ rpcClient, systemId: config.systemId });
      const plan = planSetSystem({ config, startAt: now(), systemName });
      return dryRunPlan({
        summary: `Would put ${systemName ?? unknownName({ thing: "system" })} into maintenance for ${config.durationMinutes} minute(s), starting now.`,
        payload: serializePlan(plan),
      });
    },
    execute: async ({ config, logger, rpcClient, runId, scope, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: [aboutSystems([config.systemId])],
        }),
      });
      if (refused) return refused;
      const startAt = now();
      const systemName = config.title
        ? undefined
        : await findSystemName({ rpcClient, systemId: config.systemId });
      // Drive the create through the reactive `maintenance` entity (§10.2):
      // the REAL write runs inside `apply` and the deriver fires
      // `maintenance.created`. The id is generated up front so the create's
      // `prev` snapshot reads the not-yet-existing row as absent.
      const maintenanceId = crypto.randomUUID();
      let created!: Awaited<ReturnType<typeof deps.service.createMaintenance>>;
      await writeMaintenanceEntity({
        handle: deps.entityHandle,
        maintenanceId,
        opts: mutationOpts({ runId, scope }),
        apply: async () => {
          created = await deps.service.createMaintenance(
            planSetSystem({ config, startAt, systemName }),
            maintenanceId,
          );
          return readMaintenanceEntityState({
            service: deps.service,
            written: created,
          });
        },
      });
      await follow({
        logger,
        maintenanceId: created.id,
        run: (after) => after.created({ maintenance: created }),
      });
      const artifact = toArtifact(created);
      logger.info(
        `Automation parked system ${config.systemId} via maintenance ${created.id}`,
      );
      return { ok: true, externalId: created.id, artifact };
    },
  });

  const clearSystemAction = defineAction({
    id: "clear_system",
    label: "Clear system maintenance",
    description:
      "Close every active or scheduled maintenance window that covers this system.",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: clearSystemConfigSchema }),
    produces: clearedWindowsArtifactType,
    dryRun: async ({ config, runAsAccess }) => {
      const active = await deps.service.getMaintenancesForSystem(config.systemId);
      const denied = await clearProblems({
        runAsAccess,
        systemId: config.systemId,
        windows: active,
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const message = config.message ?? "Cleared by automation";
      return dryRunPlan({
        summary:
          active.length === 0
            ? "No active or scheduled maintenance covers this system; nothing would be closed."
            : `Would close ${countLabel({ count: active.length, singular: "maintenance window" })} covering this system.`,
        payload: {
          systemId: config.systemId,
          message,
          windows: active.map((w) => ({
            maintenanceId: w.id,
            title: w.title,
            before: { status: w.status },
            after: { status: "completed" },
          })),
        },
        externalId: config.systemId,
      });
    },
    execute: async ({ config, logger, runId, scope, runAsAccess }) => {
      const active = await deps.service.getMaintenancesForSystem(config.systemId);
      const refused = refusedBy({
        problems: await clearProblems({
          runAsAccess,
          systemId: config.systemId,
          windows: active,
        }),
      });
      if (refused) return refused;
      const closedIds: string[] = [];
      const message = config.message ?? "Cleared by automation";
      for (const window of active) {
        // Drive each close through the reactive `maintenance` entity (§10.2):
        // the REAL close runs inside `apply` and the deriver fires
        // `maintenance.updated` from the status → completed transition.
        let closed: Awaited<ReturnType<typeof deps.service.closeMaintenance>>;
        await writeMaintenanceEntity({
          handle: deps.entityHandle,
          maintenanceId: window.id,
          opts: mutationOpts({ runId, scope }),
          apply: async () => {
            closed = await deps.service.closeMaintenance(window.id, message);
            // Fall back to the pre-close window so the diff is a no-op when the
            // row vanished mid-write (the loop just skips it below).
            return readMaintenanceEntityState({
              service: deps.service,
              written: closed?.maintenance ?? window,
            });
          },
        });
        // Gone, or finished by someone else in the meantime.
        if (closed?.outcome !== "closed") continue;
        const saved = closed.maintenance;
        closedIds.push(saved.id);
        await follow({
          logger,
          maintenanceId: saved.id,
          run: (after) =>
            after.changed({
              maintenance: saved,
              action: "closed",
              verb: "completed",
              message,
            }),
        });
      }
      logger.info(
        `Automation cleared maintenance for system ${config.systemId} (${closedIds.length} window(s))`,
      );
      return {
        ok: true,
        externalId: config.systemId,
        artifact: { systemId: config.systemId, closedMaintenanceIds: closedIds },
      };
    },
  });

  return [
    createAction,
    updateAction,
    addUpdateAction,
    setSystemAction,
    clearSystemAction,
  ];
}
