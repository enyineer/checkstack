/**
 * GitOps `Automation` entity kind (Phase 21).
 *
 * Registers `Automation` with the GitOps entity-kind registry so an
 * automation's full `AutomationDefinitionSchema` can be declared in YAML
 * and reconciled into an automation. Mirrors the System kind registration in
 * `catalog-backend`.
 *
 * Every write goes through the SAME write path as the RPC router
 * (`automation-writes.ts`): action-config validation, run-as application
 * existence, action-config secret extraction, outcome-latch cleanup and
 * problem removal are identical. This file never touches the database
 * directly. What stays GitOps-specific: upgrading old definition shapes,
 * provenance warnings, and the `managed_by = "gitops"` origin marker (a delete
 * only removes a row still carrying it).
 *
 * Reconcile is upsert-by-name (identity tracked by the GitOps engine via
 * the returned `entityId` + provenance): first sight creates, later
 * sights update in place.
 */
import type { z } from "zod";
import {
  automationAccess,
  automationContract,
} from "@checkstack/automation-common";
import { AutomationDefinitionSchema, AutomationManifestSchema } from "@checkstack/automation-common";
import { CHECKSTACK_API_VERSION, toGitOpsSpec } from "@checkstack/gitops-common";
import { type EntityKindDefinition, type GitOpsKindExtensionPoint, type KindSpecIssue } from "@checkstack/gitops-backend-api";

import type { ActionConfigSecrets } from "./action-config-secret-store";
import type { AutomationWrites } from "./automation-writes";
import { automationKindDocs } from "./gitops-kind-docs";
import {
  applyDefinitionUpgrades,
  definitionUpgradeWarning,
} from "./migration/definition-upgrades";

/**
 * GitOps spec for `kind: Automation`: the automation definition itself (the
 * schema the editor, the API and the AI propose tool validate), derived
 * with `toGitOpsSpec` so its whole-definition checks stay intact and
 * a new resource picker in the definition must be mapped to a reference.
 */
export const automationSpec = toGitOpsSpec({
  form: AutomationManifestSchema,
  keepDefaults: true,
});

/** Origin marker stamped on GitOps-managed automations. */
export const GITOPS_MANAGED_BY = "gitops";

/**
 * Metadata label carrying the application (service account) id the automation
 * runs as. GitOps is admin/declarative, so no interactive bind-authority check
 * applies, but the application must exist (the shared write path checks it).
 * Absent -> the automation has no service account and will not run until one
 * is set.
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

interface EntityMetadata {
  name: string;
  title?: string;
  description?: string;
  labels?: Record<string, string>;
}

interface ReconcileArgs {
  /** The shared automation write path (the router's). */
  writes: AutomationWrites;
  entity: {
    metadata: EntityMetadata;
    /**
     * The spec as the GitOps engine validated it against `specSchema`
     * (`AutomationManifestSchema`): its INPUT shape, before defaults. It is
     * re-parsed below, which fills the defaults.
     */
    spec: z.input<typeof AutomationManifestSchema>;
  };
  existingEntityId?: string;
  logger: { info: (msg: string) => void };
  /**
   * Finds literal secret values to warn about. Optional for unit tests that
   * exercise only the row mapping.
   */
  secrets?: Pick<ActionConfigSecrets, "findLiterals">;
  /**
   * Record a sync warning on the entity's provenance (GitOps
   * `context.addWarning`). Used to flag literal secret values in the spec and
   * upgraded definition shapes.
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

/** A metadata label, trimmed; blank means "not set". */
function readLabel({
  labels,
  key,
}: {
  labels?: Record<string, string>;
  key: string;
}): string | null {
  const raw = labels?.[key]?.trim();
  return raw && raw.length > 0 ? raw : null;
}

/** The display name: `metadata.title`, falling back to `metadata.name`. */
function displayName(metadata: EntityMetadata): string {
  return metadata.title ?? metadata.name;
}

/**
 * Reconcile an `Automation` descriptor through the shared write path.
 * Returns the persisted automation id. An invalid draft (bad action config,
 * unknown run-as application) throws, failing the reconcile with the same
 * message the API would return.
 */
export async function reconcileAutomation(
  args: ReconcileArgs,
): Promise<{ entityId: string }> {
  const { writes, entity, existingEntityId, logger, secrets } = args;
  const name = displayName(entity.metadata);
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
  const definition = AutomationDefinitionSchema.parse({ ...upgraded.definition, name });
  const description = entity.metadata.description ?? definition.description;
  const group = readLabel({ labels: entity.metadata.labels, key: GITOPS_GROUP_LABEL });
  const runAs = readLabel({ labels: entity.metadata.labels, key: GITOPS_RUNAS_LABEL });

  if (secrets && args.addWarning) {
    const literals = await secrets.findLiterals(definition);
    if (literals.length > 0) args.addWarning(literalSecretWarning(literals));
  }

  if (existingEntityId) {
    const updated = await writes.update({
      input: {
        id: existingEntityId,
        name,
        description: description ?? null,
        group,
        definition,
        runAs,
        managedBy: GITOPS_MANAGED_BY,
      },
    });
    if (updated) {
      for (const { path, message } of updated.warnings) {
        args.addWarning?.(`${path.join(".")}: ${message}`);
      }
      logger.info(`GitOps: updated Automation "${name}" (id: ${updated.automation.id})`);
      return { entityId: updated.automation.id };
    }
    // Row vanished (manual delete between syncs) - fall through to create.
  }

  const created = await writes.create({
    input: {
      name,
      description,
      group: group ?? undefined,
      status: "enabled",
      definition,
      runAs,
      managedBy: GITOPS_MANAGED_BY,
    },
  });
  for (const { path, message } of created.warnings) {
    args.addWarning?.(`${path.join(".")}: ${message}`);
  }
  logger.info(`GitOps: created Automation "${name}" (id: ${created.automation.id})`);
  return { entityId: created.automation.id };
}

/**
 * Delete a GitOps-managed automation through the shared write path. Idempotent
 * and guarded: only deletes a row still tagged `managed_by = "gitops"`, so a
 * row an operator took over manually (clearing the marker) is left alone.
 */
export async function deleteAutomationEntity({
  writes,
  entityId,
  logger,
}: {
  writes: AutomationWrites;
  entityId?: string;
  logger: { info: (msg: string) => void };
}): Promise<void> {
  if (!entityId) return;
  const deleted = await writes.delete({
    id: entityId,
    onlyIfManagedBy: GITOPS_MANAGED_BY,
  });
  if (deleted) logger.info(`GitOps: deleted Automation (id: ${entityId})`);
}

/**
 * Semantic checks of an `Automation` manifest, by the SAME rules the write
 * path enforces, so the manifest validator and a real sync agree. Runs on an
 * unvalidated spec too: a spec the definition schema rejects reports nothing
 * here (the schema errors already cover it).
 */
export async function validateAutomationEntity({
  writes,
  entity,
  existingEntityId,
}: {
  writes: AutomationWrites;
  entity: { metadata: EntityMetadata; spec?: Record<string, unknown> };
  existingEntityId?: string;
}): Promise<KindSpecIssue[]> {
  const parsed = AutomationDefinitionSchema.safeParse({
    ...applyDefinitionUpgrades(entity.spec ?? {}).definition,
    name: displayName(entity.metadata),
  });
  if (!parsed.success) return [];
  const issues = await writes.collectIssues({
    definition: parsed.data,
    runAs: readLabel({ labels: entity.metadata.labels, key: GITOPS_RUNAS_LABEL }),
    existingId: existingEntityId,
  });
  return issues.map((issue) =>
    issue.path[0] === "runAs"
      ? {
          message: issue.message,
          fix: `Set metadata.labels.${GITOPS_RUNAS_LABEL} to the id of an existing application, or remove the label.`,
        }
      : { path: issue.path.join("."), message: issue.message },
  );
}

/** The `Automation` kind, writing through the router's write path. */
export function buildAutomationKind({
  getWrites,
  secrets,
}: {
  /** Lazy accessor: the write path is built in init, used at reconcile time. */
  getWrites: () => AutomationWrites;
  secrets?: Pick<ActionConfigSecrets, "findLiterals">;
}): EntityKindDefinition<z.input<typeof AutomationManifestSchema>> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "Automation",
    label: "Automation",
    specSchema: automationSpec.specSchema,
    readAccess: automationAccess.read,
    docs: automationKindDocs,
    validate: ({ entity, existingEntityId }) =>
      validateAutomationEntity({ writes: getWrites(), entity, existingEntityId }),
    reconcile: ({ entity, existingEntityId, context }) =>
      reconcileAutomation({
        writes: getWrites(),
        entity,
        existingEntityId,
        logger: context.logger,
        secrets,
        addWarning: context.addWarning,
      }),
    // The API delete: its declared `deletes` releases the automation's grants.
    deleteProcedure: automationContract.deleteAutomation,
    delete: ({ entityId, context }) =>
      deleteAutomationEntity({
        writes: getWrites(),
        entityId,
        logger: context.logger,
      }),
  };
}

export function registerAutomationGitOpsKind({
  kindRegistry,
  ...deps
}: Parameters<typeof buildAutomationKind>[0] & {
  kindRegistry: GitOpsKindExtensionPoint;
}): void {
  kindRegistry.register(buildAutomationKind(deps));
}
