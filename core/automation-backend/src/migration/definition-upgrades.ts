/**
 * Automation definition upgrades: the ONE place a stored automation definition
 * is rewritten to a newer shape.
 *
 * A definition reaches the `automations` table on two paths:
 *
 * 1. It is already stored (created in the UI, by the AI or by an older
 *    release). The boot migration {@link runDefinitionUpgradeMigration}
 *    rewrites every stored row.
 * 2. It comes from a GitOps repository. The `Automation` kind's reconcile
 *    ({@link applyDefinitionUpgrades} in `gitops-kinds.ts`) applies the same
 *    upgrades to every imported spec, so a stale file can never write the old
 *    shape back, and records a sync warning that names the change the user
 *    should make in their repository.
 *
 * Both paths iterate {@link DEFINITION_UPGRADES}; there is no other way to
 * rewrite a definition. `definition-upgrades.test.ts` runs every registered
 * upgrade's example through both paths, and a source guard fails when a file
 * under `migration/` updates the automations table itself.
 *
 * Every upgrade is pure and idempotent: an already-upgraded definition yields
 * `changes === 0`, so both paths are safe to run on every boot and every sync.
 */
import { eq } from "drizzle-orm";
import {
  emitResourceLifecycle,
  type EmitHookFn,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";

import {
  StoredAutomationDefinitionSchema,
  automationResourceTypes,
  type AutomationDefinition,
} from "@checkstack/automation-common";
import * as schema from "../schema";
import {
  CLEAR_SYSTEM_ACTION,
  NEW_LOCAL_NAME,
  OLD_LOCAL_NAME,
  rewriteClearedWindowsReferences,
} from "./cleared-windows-references";
import {
  HEALTH_CHANGED_EVENT,
  LEGACY_FLAPPING_EVENT,
  rewriteFlappingTriggers,
} from "./flapping-to-window";
import { rewriteMovedTriggerIds } from "./moved-trigger-ids";
import {
  CANONICAL_KEY,
  REMOVED_ALIAS,
  rewriteTriggerEventIdAlias,
} from "./trigger-event-id-alias";

type Db = SafeDatabase<typeof schema>;
type Definition = Record<string, unknown>;

export interface DefinitionUpgradeResult {
  definition: Definition;
  /** Number of places rewritten; 0 means "unchanged". */
  changes: number;
  /** Extra detail for the log and the sync warning. */
  note?: string;
}

export interface DefinitionUpgrade {
  /** Stable id, used in logs and tests. */
  id: string;
  /** Pure, idempotent rewrite. */
  upgrade: (definition: Definition) => DefinitionUpgradeResult;
  /**
   * What the user must change in their GitOps file. Shown as the sync warning
   * whenever a reconciled spec still needed this upgrade.
   */
  repositoryHint: string;
  /**
   * A definition that needs the upgrade and its expected result. Every upgrade
   * must carry one: the registry test runs it through the boot migration AND
   * the GitOps reconcile path.
   */
  example: { before: Definition; after: Definition };
}

export const flappingTriggerUpgrade: DefinitionUpgrade = {
  id: "flapping-to-window",
  upgrade: (definition) => {
    const outcome = rewriteFlappingTriggers(definition);
    return {
      definition: outcome.definition,
      changes: outcome.rewritten,
      note: outcome.replacedFilter
        ? "a pre-existing trigger filter was replaced with the canonical unhealthy-transition filter"
        : undefined,
    };
  },
  repositoryHint: `Replace the removed "${LEGACY_FLAPPING_EVENT}" trigger with "${HEALTH_CHANGED_EVENT}" plus a filter and a window (count/minutes).`,
  example: {
    before: {
      name: "Flapping",
      triggers: [
        { event: LEGACY_FLAPPING_EVENT, config: { transitions: 4, windowMinutes: 30 } },
      ],
      actions: [],
    },
    after: {
      name: "Flapping",
      triggers: [
        {
          event: HEALTH_CHANGED_EVENT,
          filter: 'trigger.payload.newStatus != "healthy"',
          window: { count: 4, minutes: 30, refire: "once" },
        },
      ],
      actions: [],
    },
  },
};

export const clearedWindowsReferenceUpgrade: DefinitionUpgrade = {
  id: "cleared-windows-references",
  upgrade: (definition) => {
    const outcome = rewriteClearedWindowsReferences(definition);
    return { definition: outcome.definition, changes: outcome.rewritten };
  },
  repositoryHint: `A "${CLEAR_SYSTEM_ACTION}" step now produces "${NEW_LOCAL_NAME}": change artifacts.<step id>.${OLD_LOCAL_NAME} to artifacts.<step id>.${NEW_LOCAL_NAME}.`,
  example: {
    before: {
      name: "Clear",
      triggers: [{ event: "incident.resolved" }],
      actions: [
        { id: "clear", action: CLEAR_SYSTEM_ACTION, config: { systemId: "s" } },
        {
          action: "automation.log",
          config: { message: "{{ artifacts.clear.window.closedMaintenanceIds }}" },
        },
      ],
    },
    after: {
      name: "Clear",
      triggers: [{ event: "incident.resolved" }],
      actions: [
        { id: "clear", action: CLEAR_SYSTEM_ACTION, config: { systemId: "s" } },
        {
          action: "automation.log",
          config: {
            message: "{{ artifacts.clear.cleared_windows.closedMaintenanceIds }}",
          },
        },
      ],
    },
  },
};

/**
 * The removed `trigger.eventId` scope alias. Stored rows were rewritten by
 * drizzle migration 0019; this keeps a GitOps file that still uses the alias
 * from writing it back (see `trigger-event-id-alias.ts`).
 */
export const triggerEventIdAliasUpgrade: DefinitionUpgrade = {
  id: "trigger-event-id-alias",
  upgrade: (definition) => {
    const outcome = rewriteTriggerEventIdAlias(definition);
    return { definition: outcome.definition, changes: outcome.rewritten };
  },
  repositoryHint: `The run-scope alias "${REMOVED_ALIAS}" was removed: replace every ${REMOVED_ALIAS} (and trigger["eventId"]) with ${CANONICAL_KEY}.`,
  example: {
    before: {
      name: "Alias",
      triggers: [{ event: "incident.created", filter: 'trigger.eventId == "incident.created"' }],
      actions: [
        {
          action: "automation.log",
          config: { message: "{{ trigger.eventId }} / {{ trigger['eventId'] }}" },
        },
      ],
    },
    after: {
      name: "Alias",
      triggers: [{ event: "incident.created", filter: 'trigger.event == "incident.created"' }],
      actions: [
        {
          action: "automation.log",
          config: { message: "{{ trigger.event }} / {{ trigger['event'] }}" },
        },
      ],
    },
  },
};

/**
 * Trigger ids that moved to the plugin that owns their hook
 * (`automation.numeric_state` -> `healthcheck.numeric_state`). Stored rows were
 * rewritten by drizzle migrations 0020 and 0027; this keeps a GitOps file naming the old
 * id from writing it back.
 */
export const movedTriggerIdUpgrade: DefinitionUpgrade = {
  id: "moved-trigger-ids",
  upgrade: (definition) => {
    const outcome = rewriteMovedTriggerIds(definition);
    return { definition: outcome.definition, changes: outcome.rewritten };
  },
  repositoryHint:
    'The trigger "automation.numeric_state" is now "healthcheck.numeric_state": rename it in your repository file. If the file refers to the trigger as "automation_numeric_state", also give the trigger that id.',
  example: {
    before: {
      name: "Slow checks",
      triggers: [{ event: "automation.numeric_state", config: { field: "latencyMs", above: 500 } }],
      actions: [],
    },
    after: {
      name: "Slow checks",
      triggers: [{ event: "healthcheck.numeric_state", config: { field: "latencyMs", above: 500 } }],
      actions: [],
    },
  },
};

/** Every definition upgrade, oldest first. Append new ones at the end. */
export const DEFINITION_UPGRADES: readonly DefinitionUpgrade[] = [
  flappingTriggerUpgrade,
  clearedWindowsReferenceUpgrade,
  triggerEventIdAliasUpgrade,
  movedTriggerIdUpgrade,
];

export interface AppliedUpgrade {
  id: string;
  changes: number;
  note?: string;
  repositoryHint: string;
}

/** Apply every upgrade in order. `applied` lists only the ones that changed something. */
export function applyDefinitionUpgrades(
  definition: Definition,
  upgrades: readonly DefinitionUpgrade[] = DEFINITION_UPGRADES,
): { definition: Definition; applied: AppliedUpgrade[] } {
  let current = definition;
  const applied: AppliedUpgrade[] = [];
  for (const upgrade of upgrades) {
    const result = upgrade.upgrade(current);
    if (result.changes === 0) continue;
    current = result.definition;
    applied.push({
      id: upgrade.id,
      changes: result.changes,
      note: result.note,
      repositoryHint: upgrade.repositoryHint,
    });
  }
  return { definition: current, applied };
}

/** The GitOps sync warning for a spec that still needed upgrades. */
export function definitionUpgradeWarning({
  automationName,
  applied,
}: {
  automationName: string;
  applied: AppliedUpgrade[];
}): string {
  const hints = applied
    .map((entry) => `${entry.repositoryHint}${entry.note ? ` (${entry.note})` : ""}`)
    .join(" ");
  return (
    `Automation "${automationName}" uses an outdated definition shape. It was ` +
    `upgraded on import, but the file in your repository still has the old ` +
    `form. Update it: ${hints}`
  );
}

/** Rows rewritten per transaction (each batch records one outbox event). */
const UPGRADE_BATCH_SIZE = 100;

/**
 * Boot migration: apply {@link DEFINITION_UPGRADES} to every stored
 * automation. Idempotent, safe on every boot.
 */
export async function runDefinitionUpgradeMigration({
  db,
  logger,
  emitHook,
  upgrades = DEFINITION_UPGRADES,
}: {
  db: Db;
  logger: Pick<Logger, "info">;
  /** Announces the rewritten rows as updated automations. */
  emitHook: EmitHookFn;
  upgrades?: readonly DefinitionUpgrade[];
}): Promise<{ scanned: number; migrated: number }> {
  const rows = await db
    .select({
      id: schema.automations.id,
      name: schema.automations.name,
      managedBy: schema.automations.managedBy,
      definition: schema.automations.definition,
    })
    .from(schema.automations);

  // Decide every rewrite first (pure), then write them in batches: each batch
  // is ONE transaction holding the row updates and the `updated` outbox event
  // for exactly the ids it wrote.
  const pending: Array<{
    id: string;
    name: string;
    managedBy: string | null;
    definition: AutomationDefinition;
    applied: AppliedUpgrade[];
  }> = [];
  for (const row of rows) {
    const outcome = applyDefinitionUpgrades(row.definition, upgrades);
    if (outcome.applied.length === 0) continue;
    // The column holds an AutomationDefinition: write the upgraded JSON only
    // once it validates. A row that still fails stays as it was (it already
    // failed to load before the upgrade), so nothing is lost.
    const upgraded = StoredAutomationDefinitionSchema.safeParse(outcome.definition);
    if (!upgraded.success) {
      logger.info(
        `definition upgrade skipped on automation ${row.id} (${row.name}): the upgraded definition does not validate (${upgraded.error.issues
          .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
          .join("; ")})`,
      );
      continue;
    }
    pending.push({
      id: row.id,
      name: row.name,
      managedBy: row.managedBy,
      definition: upgraded.data,
      applied: outcome.applied,
    });
  }

  let migrated = 0;
  for (let start = 0; start < pending.length; start += UPGRADE_BATCH_SIZE) {
    const batch = pending.slice(start, start + UPGRADE_BATCH_SIZE);
    await db.transaction(async (tx) => {
      for (const row of batch) {
        await tx
          .update(schema.automations)
          .set({ definition: row.definition, updatedAt: new Date() })
          .where(eq(schema.automations.id, row.id));
      }
      await emitResourceLifecycle({
        emitHook,
        event: "updated",
        resourceType: automationResourceTypes.automation,
        ids: batch.map((row) => row.id),
        changedFields: ["definition"],
        tx,
      });
    });
    migrated += batch.length;
    for (const row of batch) {
      for (const entry of row.applied) {
        logger.info(
          `definition upgrade ${entry.id}: ${entry.changes} change(s) on automation ${row.id} (${row.name})${
            entry.note ? `; ${entry.note}` : ""
          }${row.managedBy ? `; managed by ${row.managedBy}: ${entry.repositoryHint}` : ""}`,
        );
      }
    }
  }
  return { scanned: rows.length, migrated };
}
