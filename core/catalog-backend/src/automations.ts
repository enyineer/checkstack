/**
 * Catalog triggers + actions registered with the Automation Platform.
 *
 * Triggers (`system.created`, `system.updated`, `system.deleted`) are
 * declared here and attached to the `catalog-system` entity.
 * Actions wrap the existing `EntityService` so operators can mutate
 * systems from automation flows (e.g. "when an incident is resolved,
 * clear the system's `incident_severity` metadata field").
 *
 * `system.set_maintenance` / `system.clear_maintenance` are NOT in
 * this file — those wrap maintenance-backend RPCs and ship as part of
 * the maintenance Phase 9 chunk. `system.health_changed` is owned by
 * the healthcheck chunk where the aggregation data lives.
 *
 * The metadata action writes through its own transaction (the merge must happen
 * while the row is locked) and otherwise behaves like an edit in the app: it
 * refuses a system managed in Git, records the lifecycle event, invalidates the
 * catalog cache and tells open pages.
 */
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { entityRef } from "@checkstack/automation-common";
import { z } from "zod";
import {
  emitResourceLifecycle,
  type EmitHookFn,
} from "@checkstack/backend-api";
import { configString, Versioned, withConfigMeta, noLongerExistsText } from "@checkstack/common";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import type { DefinedAction } from "@checkstack/automation-backend-api";
import { defineAction, defineEntityTrigger, dryRunPlan, dryRunProblems, refusedBy, runAsProblems, type EntityHandle } from "@checkstack/automation-backend-api";
import type { EntityService } from "./services/entity-service";
import type { CatalogWriteService } from "./services/catalog-writes";
import type { createCatalogCache } from "./cache";
import {
  catalogLiveSystemChangeToPayload,
  catalogSystemChangeToPayload,
  catalogSystemEntity,
  toCatalogSystemState,
  writeCatalogSystemEntity,
  type CatalogSystemState,
} from "./catalog-entity";

// ─── Payload schemas — match the hook payloads exactly ─────────────────

const systemCreatedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  systemName: z.string(),
});

const systemUpdatedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  systemName: z.string(),
  changedFields: z.array(z.enum(["name", "description", "metadata"])),
});

const systemDeletedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  systemName: z.string().optional(),
});

// ─── Triggers ──────────────────────────────────────────────────────────

// ENTITY-DRIVEN: declared on the `catalog-system` entity (see
// `catalog-entity.ts`), fired by its changes. Their qualified ids are
// `catalog.created` / `.updated` / `.deleted`.
export const systemCreatedTrigger = defineEntityTrigger({
  entity: catalogSystemEntity,
  id: "created",
  label: "System created",
  description: "Fires when a new system is added to the catalog",
  category: "Catalog",
  icon: "Activity",
  payloadSchema: systemCreatedPayloadSchema,
  toPayload: catalogLiveSystemChangeToPayload,
  contextKey: ({ payload: p }) => p.systemId,
  when: (changed) => changed.prev === null && changed.next !== null,
});

export const systemUpdatedTrigger = defineEntityTrigger({
  entity: catalogSystemEntity,
  id: "updated",
  label: "System updated",
  description: "Fires when a system's name, description, or metadata changes",
  category: "Catalog",
  icon: "Activity",
  payloadSchema: systemUpdatedPayloadSchema,
  toPayload: catalogLiveSystemChangeToPayload,
  contextKey: ({ payload: p }) => p.systemId,
  when: (changed) => changed.prev !== null && changed.next !== null,
});

export const systemDeletedTrigger = defineEntityTrigger({
  entity: catalogSystemEntity,
  id: "deleted",
  label: "System deleted",
  description: "Fires when a system is removed from the catalog",
  category: "Catalog",
  icon: "Activity",
  payloadSchema: systemDeletedPayloadSchema,
  toPayload: catalogSystemChangeToPayload,
  contextKey: ({ payload: p }) => p.systemId,
  when: (changed) => changed.next === null,
});

/** The catalog system triggers, in the order they are declared on the entity. */
export const catalogTriggers = [
  systemCreatedTrigger,
  systemUpdatedTrigger,
  systemDeletedTrigger,
];

// ─── Action: system.update_metadata ────────────────────────────────────

const systemUpdateMetadataConfigSchema = z.object({
  systemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": {
      summary: "The system whose metadata this step changes.",
      details:
        "Pick a fixed system, or switch to a template to change the system the event is about.",
      example: "{{ trigger.payload.systemId }}",
    },
  })
    .min(1)
    .max(200)
    .describe("The system whose metadata to change")
    .meta({ title: "System" }),
  /**
   * Strategy for combining `metadata` with the system's existing
   * metadata object:
   *   - `merge` (default): shallow-merge — preserves untouched keys.
   *   - `replace`: overwrite the entire metadata object.
   */
  strategy: withConfigMeta({
    schema: z.enum(["merge", "replace"]),
    meta: {
      "x-enum-labels": {
        merge: { label: "Merge", description: "Set these keys and keep the others." },
        replace: { label: "Replace", description: "Remove all other keys first." },
      },
      "x-help": {
        summary: "Whether the keys below are added to the existing metadata or replace all of it.",
        details:
          "merge only touches the keys you list and keeps the rest. replace deletes every key you do not list, so use it only when nothing else writes metadata.",
        example: "merge",
      },
    },
  })
    .default("merge")
    .describe("merge = keep other keys and set these; replace = overwrite all metadata").meta({ title: "How to combine" }),
  metadata: withConfigMeta({
    schema: z.record(z.string(), z.unknown()),
    meta: {
      "x-help": {
        summary: "The keys and values to write, as JSON.",
        details:
          "Values may contain {{ }} templates; a templated value is stored as text. With merge, a key you leave out keeps its current value.",
        example: '{ "incident_severity": "{{ trigger.payload.severity }}" }',
      },
    },
  })
    .describe("New metadata key-value pairs"),
});

export type SystemUpdateMetadataConfig = z.infer<
  typeof systemUpdateMetadataConfigSchema
>;

const systemRecordArtifactSchema = z.object({
  systemId: entityRef("catalog.system"),
  systemName: z.string(),
  metadata: z.record(z.string(), z.unknown()),
});

export const systemRecordArtifactType = defineArtifactType({
  id: "system_record",
  label: "System record",
  description: "Snapshot of a system after an automation-driven change",
  schema: systemRecordArtifactSchema,
});

/**
 * The metadata a system ends up with. Shared by `execute` and `dryRun` so the
 * preview can never drift from what is written.
 */
export function planMetadataUpdate({
  existingMetadata,
  config,
}: {
  existingMetadata: Record<string, unknown>;
  config: Pick<SystemUpdateMetadataConfig, "strategy" | "metadata">;
}): Record<string, unknown> {
  return config.strategy === "replace"
    ? config.metadata
    : { ...existingMetadata, ...config.metadata };
}

export interface CatalogActionDeps {
  entityService: EntityService;
  cache: ReturnType<typeof createCatalogCache>;
  /**
   * Resolver for the reactive `catalog-system` entity (§10.4). The
   * `update_metadata` action mirrors its edit here; the entity's change
   * deriver fires the `catalog.updated` trigger event downstream (the old
   * `systemUpdated` hook emission was removed).
   */
  getSystemEntity?: () => EntityHandle<CatalogSystemState> | undefined;
  /** Announces the `core.resource.updated` lifecycle event for the write. */
  emitHook?: EmitHookFn;
  /** Whether a repository manages the system. Throws when that is unknown. */
  isManagedInGit: (systemId: string) => Promise<boolean>;
  /** Tells open pages that the system changed. */
  broadcastChanged: CatalogWriteService["broadcastChanged"];
}

/** Why a step may not change a system that a Git repository manages. */
export const SYSTEM_MANAGED_IN_GIT_MESSAGE =
  "This system is managed in Git. Change its metadata in the repository.";

/**
 * What a run's failure says when the system a step points at no longer exists.
 * The id is internal and never shown to readers: the step's own config (in
 * Technical details) still names it.
 */
export const SYSTEM_GONE_MESSAGE =
  "The system this step points to no longer exists. Pick another system in the automation.";

export function createCatalogActions(
  deps: CatalogActionDeps,
): DefinedAction[] {
  const updateMetadata = defineAction({
    id: "update_metadata",
    label: "Update system metadata",
    description:
      "Change the metadata of a system, for example to flag it for other automations.",
    category: "Catalog",
    icon: "FilePenLine",
    config: new Versioned({
      version: 1,
      schema: systemUpdateMetadataConfigSchema,
    }),
    produces: systemRecordArtifactType,
    // Reads the system, writes nothing: reports the metadata diff.
    dryRun: async ({ config, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: [{ rule: catalogAccess.system.manage, ids: [config.systemId] }],
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const existing = await deps.entityService.getSystem(config.systemId);
      if (!existing) {
        return dryRunProblems({
          problems: [SYSTEM_GONE_MESSAGE],
        });
      }
      if (await deps.isManagedInGit(existing.id)) {
        return dryRunProblems({ problems: [SYSTEM_MANAGED_IN_GIT_MESSAGE] });
      }
      const before =
        (existing.metadata as Record<string, unknown> | null) ?? {};
      const after = planMetadataUpdate({ existingMetadata: before, config });
      return dryRunPlan({
        summary: `Would ${config.strategy} ${Object.keys(config.metadata).length} metadata key(s) on system "${existing.name}".`,
        payload: {
          systemId: existing.id,
          systemName: existing.name,
          strategy: config.strategy,
          before,
          after,
        },
        externalId: existing.id,
        artifact: {
          systemId: existing.id,
          systemName: existing.name,
          metadata: after,
        },
      });
    },
    execute: async ({ config, logger, runId, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: [{ rule: catalogAccess.system.manage, ids: [config.systemId] }],
        }),
      });
      if (refused) return refused;
      const existing = await deps.entityService.getSystem(config.systemId);
      if (!existing) {
        return {
          ok: false,
          error: SYSTEM_GONE_MESSAGE,
        };
      }
      if (await deps.isManagedInGit(existing.id)) {
        return { ok: false, error: SYSTEM_MANAGED_IN_GIT_MESSAGE };
      }

      // Drive the update through the reactive `catalog-system` entity (§10.4);
      // the REAL update runs INSIDE `apply`, so `prev` is snapshotted
      // before the write and the deriver fires `catalog.updated`. If the row
      // was race-deleted mid-update, `apply` falls back to the pre-write
      // state so the diff is a no-op (no spurious `catalog.updated`), and the
      // failure is surfaced from the captured `updated`.
      // Capture the post-write row in a holder so TS control-flow tracks the
      // assignment made inside the async `apply` closure (a plain `let`
      // mutated in a closure is invisible to CFA and would narrow to `never`).
      const captured: {
        row: Awaited<
          ReturnType<typeof deps.entityService.updateSystemMetadata>
        > | null;
      } = { row: null };
      await writeCatalogSystemEntity({
        handle: deps.getSystemEntity?.(),
        systemId: config.systemId,
        // Run-secret masking choke point: this action resolves config
        // (including `metadata` values) against the run scope, which can
        // contain run-resolved secrets. Passing `runId` masks any such secret
        // in the `entity_transitions` rows + the cluster-wide `ENTITY_CHANGED`.
        opts: { runId },
        // The write and the outbox event share ONE transaction.
        apply: async () => {
          const state = await deps.entityService.inTransaction({
            run: async ({ tx, store }) => {
              const row = await store.updateSystemMetadata({
                id: config.systemId,
                next: (existingMetadata) =>
                  planMetadataUpdate({ existingMetadata, config }),
              });
              captured.row = row ?? null;
              if (row && deps.emitHook) {
                await emitResourceLifecycle({
                  emitHook: deps.emitHook,
                  tx,
                  event: "updated",
                  resourceType: catalogResourceTypes.system,
                  ids: [row.id],
                  changedFields: ["metadata"],
                });
              }
              return toCatalogSystemState({
                name: row?.name ?? existing.name,
                description: row?.description ?? existing.description,
                metadata: row?.metadata ?? existing.metadata,
              });
            },
          });
          // Right after the commit, before anybody reacts to the recorded event.
          if (captured.row) await deps.cache.invalidateTopology();
          return state;
        },
      });
      const updated = captured.row;
      if (!updated) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "system" }),
        };
      }

      await deps.broadcastChanged({
        entity: "system",
        action: "updated",
        id: updated.id,
      });

      logger.info(
        `Automation updated metadata on system ${updated.id} (${config.strategy})`,
      );
      return {
        ok: true,
        externalId: updated.id,
        artifact: {
          systemId: updated.id,
          systemName: updated.name,
          metadata: updated.metadata,
        },
      };
    },
  });

  return [updateMetadata];
}
