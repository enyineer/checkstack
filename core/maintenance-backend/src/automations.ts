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
import { z } from "zod";
import { configString, Versioned } from "@checkstack/backend-api";
import { CATALOG_SYSTEM_OPTIONS_RESOLVER } from "@checkstack/catalog-common";
import type {
  ActionDefinition,
  EntityHandle,
  TriggerDefinition,
} from "@checkstack/automation-backend";
import { makeEntityDrivenTriggerSetup } from "@checkstack/automation-backend";
import { SYSTEM_ACTOR } from "@checkstack/common";
import {
  MaintenanceStatusEnum,
  type MaintenanceStatus,
  MAINTENANCE_OPTIONS_RESOLVER,
} from "@checkstack/maintenance-common";

import type {
  ActionRunScope,
  EntityMutationOpts,
} from "@checkstack/automation-backend";
import type { MaintenanceService } from "./service";
import {
  toMaintenanceEntityState,
  writeMaintenanceEntity,
  type MaintenanceEntityState,
} from "./entity";

// ─── Triggers ──────────────────────────────────────────────────────────
//
// These two triggers are ENTITY-DRIVEN (reactive automation engine §10.2): the
// `maintenance` entity's change deriver fires `maintenance.created` /
// `maintenance.updated` via Stage-1 routing, so they no longer subscribe to a
// hook. A no-op `setup` (`makeEntityDrivenTriggerSetup`) keeps them in the
// editor's trigger catalog (and payload-introspectable) without re-introducing
// a hook — mirroring how the incident / catalog / dependency / healthcheck
// domains kept their registrations after migrating. The runtime
// `trigger.payload` matches these schemas via the `maintenanceChangeToPayload`
// mapper registered alongside the deriver.
//
// The reactive `maintenance` entity state is `{ status, systemIds, startAt,
// endAt }`. The descriptive fields the old hook carried (`title`,
// `description`) are NOT derivable from an entity change, so they are OMITTED
// from the entity-driven payload; the schemas declare only what the mapper
// produces.
const maintenanceCreatedPayloadSchema = z.object({
  maintenanceId: z.string(),
  status: MaintenanceStatusEnum,
  systemIds: z.array(z.string()),
  startAt: z.string(),
  endAt: z.string(),
});

const maintenanceUpdatedPayloadSchema = z.object({
  maintenanceId: z.string(),
  status: MaintenanceStatusEnum,
  systemIds: z.array(z.string()),
  startAt: z.string(),
  endAt: z.string(),
});

export const maintenanceCreatedTrigger: TriggerDefinition<
  z.infer<typeof maintenanceCreatedPayloadSchema>
> = {
  id: "created",
  displayName: "Maintenance created",
  description: "Fires when a new maintenance window is scheduled",
  category: "Maintenance",
  icon: "Wrench",
  payloadSchema: maintenanceCreatedPayloadSchema,
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof maintenanceCreatedPayloadSchema>
  >(),
  contextKey: (p) => p.maintenanceId,
};

export const maintenanceUpdatedTrigger: TriggerDefinition<
  z.infer<typeof maintenanceUpdatedPayloadSchema>
> = {
  id: "updated",
  displayName: "Maintenance updated",
  description:
    "Fires when a maintenance window's status, schedule, or affected systems change",
  category: "Maintenance",
  icon: "Wrench",
  payloadSchema: maintenanceUpdatedPayloadSchema,
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof maintenanceUpdatedPayloadSchema>
  >(),
  contextKey: (p) => p.maintenanceId,
};

/**
 * All maintenance triggers as a heterogeneous list. Typed as
 * `TriggerDefinition<unknown>[]` so the array can be iterated in the plugin
 * entry without TypeScript collapsing the union to a single payload shape.
 */
export const maintenanceTriggers: TriggerDefinition<unknown>[] = [
  maintenanceCreatedTrigger as TriggerDefinition<unknown>,
  maintenanceUpdatedTrigger as TriggerDefinition<unknown>,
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

/** A system picker (with template fallback) for maintenance targets. */
const systemIdField = () =>
  configString({
    "x-options-resolver": CATALOG_SYSTEM_OPTIONS_RESOLVER,
    "x-searchable": true,
  });

const maintenanceIdField = configString({
  "x-options-resolver": MAINTENANCE_OPTIONS_RESOLVER,
  "x-searchable": true,
})
  .min(1)
  .describe("The maintenance to change")
  .meta({ title: "Maintenance" });

const createConfigSchema = z.object({
  title: z.string().min(1).describe("Maintenance title shown on the status page"),
  description: z.string().optional().describe("What is being done and what is affected"),
  systemIds: z
    .array(systemIdField().describe("A system in maintenance"))
    .min(1)
    .describe("The systems under maintenance")
    .meta({ title: "Systems" }),
  startAt: z
    .string()
    .describe("ISO timestamp when the window starts"),
  endAt: z.string().describe("ISO timestamp when the window ends"),
  suppressNotifications: z
    .boolean()
    .optional()
    .default(false)
    .describe("Silence health-change notifications for these systems during the window"),
});

const updateConfigSchema = z.object({
  maintenanceId: maintenanceIdField,
  title: z.string().optional().describe("New title (leave empty to keep)"),
  description: z.string().optional().describe("New description (leave empty to keep)"),
  systemIds: z
    .array(systemIdField().describe("A system in maintenance"))
    .optional()
    .describe("Replace the affected systems (leave empty to keep)")
    .meta({ title: "Systems" }),
  startAt: z.string().optional().describe("New start, ISO timestamp (leave empty to keep)"),
  endAt: z.string().optional().describe("New end, ISO timestamp (leave empty to keep)"),
  suppressNotifications: z
    .boolean()
    .optional()
    .describe("Silence health-change notifications for these systems during the window"),
});

const addUpdateConfigSchema = z.object({
  maintenanceId: maintenanceIdField,
  message: z.string().min(1).describe("The update to post on the maintenance timeline"),
  statusChange: MaintenanceStatusEnum.optional().describe(
    "Optionally move the maintenance to this status with the update",
  ),
});

const setSystemConfigSchema = z.object({
  systemId: systemIdField()
    .min(1)
    .describe("The system to put into maintenance")
    .meta({ title: "System" }),
  title: z.string().optional().describe("Maintenance title (a generic one is used if empty)"),
  description: z.string().optional().describe("What is being done"),
  durationMinutes: z
    .number()
    .int()
    .min(1)
    .max(30 * 24 * 60)
    .describe("Window length in minutes (1 min – 30 days)"),
  suppressNotifications: z
    .boolean()
    .optional()
    .default(false)
    .describe("Silence health-change notifications for the system during the window"),
});

const clearSystemConfigSchema = z.object({
  systemId: systemIdField()
    .min(1)
    .describe("The system whose active maintenance to end")
    .meta({ title: "System" }),
  message: z
    .string()
    .optional()
    .describe(
      "Note appended to the maintenance update log; defaults to a generic 'cleared by automation' message",
    ),
});

// ─── Artifact ──────────────────────────────────────────────────────────

const maintenanceArtifactSchema = z.object({
  maintenanceId: z.string(),
  status: MaintenanceStatusEnum,
  systemIds: z.array(z.string()),
  startAt: z.string(),
  endAt: z.string(),
});

export type MaintenanceArtifact = z.infer<typeof maintenanceArtifactSchema>;

export const maintenanceArtifactType = {
  id: "window",
  displayName: "Maintenance window",
  description: "Maintenance row touched (created/updated/closed) by an automation",
  schema: maintenanceArtifactSchema,
} as const;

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
   * Called after every successful write an action drove through the entity
   * handle. The entity handle only fires reactive automation events, so this is
   * where the router's follow-ups (cache invalidation, the
   * `maintenance.updated` signal that also re-announces the system hub /
   * triage situation) run for automation writes too.
   */
  onChanged?: (change: MaintenanceChange) => Promise<void>;
}

export interface MaintenanceChange {
  maintenanceId: string;
  systemIds: string[];
  action: "created" | "updated" | "closed";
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

export function createMaintenanceActions(
  deps: MaintenanceActionDeps,
): ActionDefinition<unknown, unknown>[] {
  const now = deps.now ?? (() => new Date());

  const createAction: ActionDefinition<
    z.infer<typeof createConfigSchema>,
    MaintenanceArtifact
  > = {
    id: "create",
    displayName: "Schedule maintenance",
    description: "Schedule a new maintenance window",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: createConfigSchema }),
    produces: "window",
    execute: async ({ config, logger, runId, scope }) => {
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
            {
              title: config.title,
              description: config.description,
              systemIds: config.systemIds,
              startAt: new Date(config.startAt),
              endAt: new Date(config.endAt),
              suppressNotifications: config.suppressNotifications,
            },
            maintenanceId,
          );
          return toMaintenanceEntityState(created);
        },
      });
      await deps.onChanged?.({
        maintenanceId: created.id,
        systemIds: created.systemIds,
        action: "created",
      });
      const artifact = toArtifact(created);
      logger.info(`Automation scheduled maintenance ${created.id}`);
      return {
        success: true,
        externalId: created.id,
        artifact,
      };
    },
  };

  const updateAction: ActionDefinition<
    z.infer<typeof updateConfigSchema>,
    MaintenanceArtifact
  > = {
    id: "update",
    displayName: "Update maintenance",
    description: "Update an existing maintenance window's metadata or schedule",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: updateConfigSchema }),
    produces: "window",
    execute: async ({ config, logger, runId, scope }) => {
      // Probe existence first so a missing window returns a clean failure
      // without driving an entity write (no `prev` to snapshot).
      const exists = await deps.service.getMaintenance(config.maintenanceId);
      if (!exists) {
        return {
          success: false,
          error: `Maintenance not found: ${config.maintenanceId}`,
        };
      }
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
          const result = await deps.service.updateMaintenance({
            id: config.maintenanceId,
            title: config.title,
            description: config.description,
            systemIds: config.systemIds,
            startAt: config.startAt ? new Date(config.startAt) : undefined,
            endAt: config.endAt ? new Date(config.endAt) : undefined,
            suppressNotifications: config.suppressNotifications,
          });
          if (!result) {
            throw new Error(`Maintenance not found: ${config.maintenanceId}`);
          }
          updated = result;
          return toMaintenanceEntityState(updated);
        },
      });
      await deps.onChanged?.({
        maintenanceId: updated.id,
        systemIds: [...new Set([...exists.systemIds, ...updated.systemIds])],
        action: "updated",
      });
      const artifact = toArtifact(updated);
      logger.info(`Automation updated maintenance ${updated.id}`);
      return { success: true, externalId: updated.id, artifact };
    },
  };

  const addUpdateAction: ActionDefinition<
    z.infer<typeof addUpdateConfigSchema>,
    MaintenanceArtifact
  > = {
    id: "add_update",
    displayName: "Add maintenance update",
    description: "Append a status-update note to a maintenance window",
    category: "Maintenance",
    icon: "MessageSquarePlus",
    config: new Versioned({ version: 1, schema: addUpdateConfigSchema }),
    produces: "window",
    execute: async ({ config, logger, runId, scope }) => {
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
              `Maintenance ${config.maintenanceId} not found after update`,
            );
          }
          return toMaintenanceEntityState(refreshed);
        },
      }).catch((error) => {
        // The "vanished mid-write" case is a soft failure for the action, not
        // a thrown run error; rethrow anything else.
        if (!missing) throw error;
      });
      if (!refreshed) {
        return {
          success: false,
          error: `Maintenance ${config.maintenanceId} not found after update`,
        };
      }
      await deps.onChanged?.({
        maintenanceId: refreshed.id,
        systemIds: refreshed.systemIds,
        action: config.statusChange === "completed" ? "closed" : "updated",
      });
      const artifact = toArtifact(refreshed);
      logger.info(`Automation added update to maintenance ${refreshed.id}`);
      return { success: true, externalId: refreshed.id, artifact };
    },
  };

  const setSystemAction: ActionDefinition<
    z.infer<typeof setSystemConfigSchema>,
    MaintenanceArtifact
  > = {
    id: "set_system",
    displayName: "Set system maintenance",
    description:
      "Schedule a maintenance window covering a single system, starting now and lasting `durationMinutes` minutes.",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: setSystemConfigSchema }),
    produces: "window",
    execute: async ({ config, logger, runId, scope }) => {
      const startAt = now();
      const endAt = new Date(
        startAt.getTime() + config.durationMinutes * 60_000,
      );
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
            {
              title:
                config.title ?? `Automation maintenance (${config.systemId})`,
              description: config.description,
              systemIds: [config.systemId],
              startAt,
              endAt,
              suppressNotifications: config.suppressNotifications,
            },
            maintenanceId,
          );
          return toMaintenanceEntityState(created);
        },
      });
      await deps.onChanged?.({
        maintenanceId: created.id,
        systemIds: created.systemIds,
        action: "created",
      });
      const artifact = toArtifact(created);
      logger.info(
        `Automation parked system ${config.systemId} via maintenance ${created.id}`,
      );
      return { success: true, externalId: created.id, artifact };
    },
  };

  interface ClearSystemArtifact {
    systemId: string;
    closedMaintenanceIds: string[];
  }

  const clearSystemAction: ActionDefinition<
    z.infer<typeof clearSystemConfigSchema>,
    ClearSystemArtifact
  > = {
    id: "clear_system",
    displayName: "Clear system maintenance",
    description:
      "Close every active or scheduled maintenance window that covers this system.",
    category: "Maintenance",
    icon: "Wrench",
    config: new Versioned({ version: 1, schema: clearSystemConfigSchema }),
    produces: "window",
    execute: async ({ config, logger, runId, scope }) => {
      const active = await deps.service.getMaintenancesForSystem(config.systemId);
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
            return toMaintenanceEntityState(closed ?? window);
          },
        });
        if (!closed) continue;
        closedIds.push(closed.id);
        await deps.onChanged?.({
          maintenanceId: closed.id,
          systemIds: closed.systemIds,
          action: "closed",
        });
      }
      logger.info(
        `Automation cleared maintenance for system ${config.systemId} (${closedIds.length} window(s))`,
      );
      return {
        success: true,
        externalId: config.systemId,
        artifact: { systemId: config.systemId, closedMaintenanceIds: closedIds },
      };
    },
  };

  return [
    createAction as ActionDefinition<unknown, unknown>,
    updateAction as ActionDefinition<unknown, unknown>,
    addUpdateAction as ActionDefinition<unknown, unknown>,
    setSystemAction as ActionDefinition<unknown, unknown>,
    clearSystemAction as ActionDefinition<unknown, unknown>,
  ];
}
