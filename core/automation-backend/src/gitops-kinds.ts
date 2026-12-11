/**
 * GitOps `Automation` entity kind (Phase 21).
 *
 * Registers `Automation` with the GitOps entity-kind registry so an
 * automation's full `AutomationDefinitionSchema` can be declared in YAML
 * and reconciled into the `automations` table. Mirrors the System kind
 * registration in `catalog-backend`.
 *
 * Reconcile is upsert-by-name (identity tracked by the GitOps engine via
 * the returned `entityId` + provenance): first sight creates, later
 * sights update in place. Reconciled rows carry `managed_by = "gitops"`
 * so the UI can show them as declaratively managed and lock the editor
 * (the provenance lock is what actually gates the UI; `managed_by` is the
 * origin marker).
 */
import type { z } from "zod";
import { and, eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  AutomationDefinitionSchema,
  type AutomationDefinition,
} from "@checkstack/automation-common";

import { toGitOpsSpec } from "@checkstack/gitops-common";
import { randomUUID } from "node:crypto";
import { automations } from "./schema";
import * as schema from "./schema";
import type { ActionConfigSecrets } from "./action-config-secret-store";
import {
  applyDefinitionUpgrades,
  definitionUpgradeWarning,
} from "./migration/definition-upgrades";

type Db = SafeDatabase<typeof schema>;

/**
 * GitOps spec for `kind: Automation`: the automation definition itself (the
 * schema the editor, the API and the AI propose tool validate), derived
 * unchanged with `toGitOpsSpec` so its whole-definition checks stay intact and
 * a new resource picker in the definition must be mapped to a reference.
 */
export const automationSpec = toGitOpsSpec({
  form: AutomationDefinitionSchema,
  keepDefaults: true,
});

/** Origin marker stamped on GitOps-managed automations. */
export const GITOPS_MANAGED_BY = "gitops";

/**
 * Metadata label carrying the application (service account) id the automation
 * runs as. GitOps is admin/declarative, so this is trusted (no interactive
 * bind-authority check). Absent -> the automation has no service account and
 * will not run until one is set.
 */
export const GITOPS_RUNAS_LABEL = "run-as";

/**
 * Metadata label key carrying the automation's grouping label. GitOps has no
 * dedicated `group` metadata field, so a declaratively-managed automation
 * expresses its group via `metadata.labels.group`. Mirrors how `name` /
 * `description` come from `metadata`, keeping `group` out of the spec
 * (definition) tier — consistent with it being a row column, not part of the
 * definition YAML.
 */
export const GITOPS_GROUP_LABEL = "group";

interface ReconcileArgs {
  entity: {
    metadata: {
      name: string;
      title?: string;
      description?: string;
      labels?: Record<string, string>;
    };
    /**
     * The spec as the GitOps engine validated it against `specSchema`
     * (`AutomationDefinitionSchema`): its INPUT shape, before defaults. It is
     * re-parsed below, which fills the defaults.
     */
    spec: z.input<typeof AutomationDefinitionSchema>;
  };
  existingEntityId?: string;
  logger: { info: (msg: string) => void };
  /**
   * Action-config secret channel: inline `secret()` values in the spec are
   * moved into the internal secret store, the row keeps markers. Optional for
   * unit tests that exercise only the row mapping.
   */
  secrets?: ActionConfigSecrets;
  /**
   * Record a sync warning on the entity's provenance (GitOps
   * `context.addWarning`). Used to flag literal secret values in the spec.
   */
  addWarning?: (message: string) => void;
}

/**
 * The provenance warning for literal secret values in a reconciled spec. They
 * are still applied (moved into the internal secret store), but the value sits
 * in the repository in plain text.
 */
export function literalSecretWarning(paths: string[]): string {
  return (
    `Literal secret value in ${paths.join(", ")}. It was applied, but the ` +
    `value is stored in plain text in the repository. Move it to a secret ` +
    `and reference it as \${{ secrets.<name> }} instead.`
  );
}

/**
 * Resolve the grouping label from GitOps metadata. Trims and treats a
 * blank/whitespace value as "no group".
 */
function resolveGroup(labels?: Record<string, string>): string | null {
  const raw = labels?.[GITOPS_GROUP_LABEL]?.trim();
  return raw && raw.length > 0 ? raw : null;
}

/**
 * Resolve the service-account id the automation runs as from GitOps metadata.
 */
function resolveRunAs(labels?: Record<string, string>): string | null {
  const raw = labels?.[GITOPS_RUNAS_LABEL]?.trim();
  return raw && raw.length > 0 ? raw : null;
}

/**
 * Reconcile an `Automation` descriptor into the `automations` table.
 * Pure of the GitOps registry shape so it can be unit-tested directly.
 * Returns the persisted automation id.
 */
export async function reconcileAutomation(
  db: Db,
  args: ReconcileArgs,
): Promise<{ entityId: string }> {
  const { entity, existingEntityId, logger, secrets } = args;
  const name = entity.metadata.title ?? entity.metadata.name;
  // A stale file must never write an old definition shape back: apply the
  // same upgrades the boot migration applies, and tell the user to update
  // their repository.
  const upgraded = applyDefinitionUpgrades(entity.spec);
  if (upgraded.applied.length > 0) {
    const warning = definitionUpgradeWarning({
      automationName: `${name} (${entity.metadata.name})`,
      applied: upgraded.applied,
    });
    logger.info(warning);
    args.addWarning?.(warning);
  }
  // The spec IS the automation definition; re-validate defensively (the
  // GitOps engine already validated against specSchema, but parsing here
  // fills defaults like `mode` / `concurrency_scope`).
  const definition = AutomationDefinitionSchema.parse(upgraded.definition);
  const description = entity.metadata.description ?? definition.description;
  const group = resolveGroup(entity.metadata.labels);
  const runAs = resolveRunAs(entity.metadata.labels);

  if (secrets && args.addWarning) {
    const literals = await secrets.findLiterals(definition);
    if (literals.length > 0) args.addWarning(literalSecretWarning(literals));
  }

  if (existingEntityId) {
    const updateRow = async (): Promise<string | undefined> => {
      let previous: AutomationDefinition | undefined;
      let prepared = { definition };
      if (secrets) {
        const [stored] = await db
          .select({ definition: automations.definition })
          .from(automations)
          .where(eq(automations.id, existingEntityId));
        if (!stored) return undefined;
        const parsed = AutomationDefinitionSchema.safeParse(stored.definition);
        previous = parsed.success ? parsed.data : undefined;
        prepared = await secrets.prepare({
          automationId: existingEntityId,
          definition,
          stored: previous,
        });
      }
      const [row] = await db
        .update(automations)
        .set({
          name,
          description: description ?? null,
          group,
          definition: prepared.definition as unknown as Record<string, unknown>,
          runAsApplicationId: runAs,
          managedBy: GITOPS_MANAGED_BY,
          updatedAt: new Date(),
        })
        .where(eq(automations.id, existingEntityId))
        .returning({ id: automations.id });
      if (row && secrets && previous) {
        await secrets.prune({
          automationId: existingEntityId,
          previous,
          next: prepared.definition,
        });
      }
      return row?.id;
    };
    const updatedId = secrets
      ? await secrets.withLock(existingEntityId, updateRow)
      : await updateRow();
    if (updatedId) {
      logger.info(`GitOps: updated Automation "${name}" (id: ${updatedId})`);
      return { entityId: updatedId };
    }
    // Row vanished (manual delete between syncs) - fall through to insert.
  }

  const newId = randomUUID();
  const prepared = secrets
    ? await secrets.prepare({ automationId: newId, definition, stored: undefined })
    : { definition };
  const [created] = await db
    .insert(automations)
    .values({
      id: newId,
      name,
      description: description ?? null,
      group,
      status: "enabled",
      definition: prepared.definition as unknown as Record<string, unknown>,
      runAsApplicationId: runAs,
      managedBy: GITOPS_MANAGED_BY,
    })
    .returning({ id: automations.id });
  if (!created) throw new Error("reconcileAutomation: insert returned no rows");
  logger.info(`GitOps: created Automation "${name}" (id: ${created.id})`);
  return { entityId: created.id };
}

/**
 * Delete a GitOps-managed automation. Idempotent + guarded: only deletes
 * rows still tagged `managed_by = "gitops"` so a row an operator took
 * over manually (clearing the marker) is left alone.
 */
export async function deleteAutomationEntity(
  db: Db,
  args: {
    entityId?: string;
    logger: { info: (msg: string) => void };
    /** Deletes the automation's extracted action-config secrets too. */
    secrets?: ActionConfigSecrets;
  },
): Promise<void> {
  const { entityId, secrets } = args;
  if (!entityId) return;
  const managed = and(
    eq(automations.id, entityId),
    eq(automations.managedBy, GITOPS_MANAGED_BY),
  );
  const deleteRow = async (): Promise<void> => {
    if (secrets) {
      const [stored] = await db
        .select({ definition: automations.definition })
        .from(automations)
        .where(managed);
      const parsed = AutomationDefinitionSchema.safeParse(stored?.definition);
      if (stored && parsed.success) {
        await secrets.deleteAll({ automationId: entityId, definition: parsed.data });
      }
    }
    await db.delete(automations).where(managed);
  };
  await (secrets ? secrets.withLock(entityId, deleteRow) : deleteRow());
  args.logger.info(`GitOps: deleted Automation (id: ${args.entityId})`);
}
