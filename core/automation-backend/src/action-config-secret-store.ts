/**
 * Wires the action-config secret channel ({@link ./action-config-secrets}) into
 * every automation WRITE path (the store's create / update / delete, the GitOps
 * reconciler, the boot backfill) and the READ path redaction the router applies.
 *
 * Writes to ONE automation are serialized under a per-automation advisory lock,
 * so a concurrent writer's orphan prune can never delete a secret another
 * writer's definition still points at (state-and-scale: N pods, one database).
 */
import { noLongerExistsText } from "@checkstack/common";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { runUpgradeStep } from "@checkstack/backend-api";
import type {
  AdvisoryLockService,
  SafeDatabase,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import {
  AutomationDefinitionSchema,
  StoredAutomationDefinitionSchema,
  type Automation,
  type AutomationDefinition,
} from "@checkstack/automation-common";

import {
  deleteDefinitionSecrets,
  prepareDefinitionSecrets,
  pruneDefinitionSecrets,
  redactDefinitionSecrets,
  type GetActionSchema,
  findLiteralDefinitionSecrets,
} from "./action-config-secrets";
import type { AutomationStore } from "./automation-store";
import { automations } from "./schema";

/** The channel bound to this instance's registries and secret store. */
export interface ActionConfigSecrets {
  /** Merge kept secrets + extract inline values. Returns the definition to store. */
  prepare(args: {
    automationId: string;
    definition: AutomationDefinition;
    stored: AutomationDefinition | undefined;
  }): Promise<{ definition: AutomationDefinition; extracted: number }>;
  /** Delete internal secrets the write orphaned. */
  prune(args: {
    automationId: string;
    previous: AutomationDefinition | undefined;
    next: AutomationDefinition;
  }): Promise<void>;
  /** Delete every internal secret an automation points at. */
  deleteAll(args: {
    automationId: string;
    definition: AutomationDefinition;
  }): Promise<void>;
  /** Serialize a read-modify-write of one automation's definition. */
  withLock<T>(automationId: string, fn: () => Promise<T>): Promise<T>;
  /** Redact an automation for an API / AI read. */
  redactAutomation<T extends { definition: AutomationDefinition }>(
    automation: T,
  ): Promise<T>;
  /** Paths of secret fields holding a literal (non-reference) value. */
  findLiterals(definition: AutomationDefinition): Promise<string[]>;
}

/** Advisory-lock key serializing writes to ONE automation's definition. */
export function automationSecretsLockKey(automationId: string): string {
  return `automation:definition:${automationId}`;
}

export function createActionConfigSecrets({
  getActionSchema,
  getInternalSecrets,
  advisoryLock,
}: {
  getActionSchema: GetActionSchema;
  getInternalSecrets: () => Promise<InternalSecretsService>;
  /** Optional: absent in unit tests (single process, no contention). */
  advisoryLock?: Pick<AdvisoryLockService, "withXactLock">;
}): ActionConfigSecrets {
  return {
    async prepare({ automationId, definition, stored }) {
      return prepareDefinitionSecrets({
        automationId,
        definition,
        stored,
        getActionSchema,
        internalSecrets: await getInternalSecrets(),
      });
    },
    async prune({ automationId, previous, next }) {
      await pruneDefinitionSecrets({
        automationId,
        previous,
        next,
        internalSecrets: await getInternalSecrets(),
      });
    },
    async deleteAll({ automationId, definition }) {
      await deleteDefinitionSecrets({
        automationId,
        definition,
        internalSecrets: await getInternalSecrets(),
      });
    },
    withLock(automationId, fn) {
      return advisoryLock
        ? advisoryLock.withXactLock({ key: automationSecretsLockKey(automationId), fn })
        : fn();
    },
    async redactAutomation(automation) {
      return {
        ...automation,
        definition: await redactDefinitionSecrets({
          definition: automation.definition,
          getActionSchema,
        }),
      };
    },
    findLiterals(definition) {
      return findLiteralDefinitionSecrets({ definition, getActionSchema });
    },
  };
}

/**
 * Wrap the automation store so create / update / delete run the secret channel.
 * Reads pass through UNREDACTED: the dispatch engine loads definitions through
 * this store and needs the markers; API reads are redacted by the router.
 */
export function withActionConfigSecrets({
  store,
  secrets,
}: {
  store: AutomationStore;
  secrets: ActionConfigSecrets;
}): AutomationStore {
  return {
    ...store,

    async create(input, options) {
      // Parse first: a ZodError must surface before any secret is written.
      const definition = AutomationDefinitionSchema.parse(input.definition);
      const id = options?.id ?? randomUUID();
      const prepared = await secrets.prepare({
        automationId: id,
        definition,
        stored: undefined,
      });
      return store.create(
        { ...input, definition: prepared.definition },
        { id, onWritten: options?.onWritten },
      );
    },

    async update(input, options) {
      if (input.definition === undefined) return store.update(input, options);
      const definition = AutomationDefinitionSchema.parse(input.definition);
      return secrets.withLock(input.id, async () => {
        const existing = await store.getById(input.id);
        if (!existing) {
        throw new Error(noLongerExistsText({ thing: "automation" }), {
          cause: { automationId: input.id },
        });
      }
        const prepared = await secrets.prepare({
          automationId: input.id,
          definition,
          stored: existing.definition,
        });
        const updated: Automation = await store.update(
          { ...input, definition: prepared.definition },
          options,
        );
        await secrets.prune({
          automationId: input.id,
          previous: existing.definition,
          next: prepared.definition,
        });
        return updated;
      });
    },

    async delete(id, options) {
      await secrets.withLock(id, async () => {
        const existing = await store.getById(id);
        // Delete the internal secrets FIRST: the stored markers are the only
        // index into them (mirrors health-check / connection deletes).
        if (existing) {
          await secrets.deleteAll({
            automationId: id,
            definition: existing.definition,
          });
        }
        await store.delete(id, options);
      });
    },
  };
}

/**
 * How long after the start {@link backfillActionConfigSecrets} runs. An instance
 * of a release that knows no markers would send them instead of the credential,
 * so the rewrite waits until a rolling upgrade is over. A literal works as
 * before until then.
 */
const BACKFILL_DELAY_MS = 10 * 60_000;

/** Runs {@link backfillActionConfigSecrets} once {@link BACKFILL_DELAY_MS} is over. */
export function scheduleActionConfigSecretBackfill({
  delayMs = BACKFILL_DELAY_MS,
  ...args
}: Omit<Parameters<typeof backfillActionConfigSecrets>[0], "logger"> & {
  logger: Pick<Logger, "debug" | "info" | "warn" | "error">;
  delayMs?: number;
}): void {
  const run = () =>
    runUpgradeStep({
      name: "Moving inline secrets of automations into the secret store",
      logger: args.logger,
      run: () => backfillActionConfigSecrets(args),
    });
  // Never keeps a stopping process alive.
  setTimeout(() => void run(), delayMs).unref();
}

/**
 * One-time (idempotent) boot backfill: move inline action-config secrets that
 * pre-date this channel out of stored automation definitions into the internal
 * secret store. Rows already holding only markers / references are untouched,
 * so it is safe on every boot; a cross-pod advisory lock lets one pod scan.
 * Fail-open per row: a row that fails is logged and left as-is, and its legacy
 * literal keeps working (the run path passes a bare literal through).
 */
export async function backfillActionConfigSecrets({
  db,
  secrets,
  advisoryLock,
  logger,
}: {
  db: SafeDatabase<{ automations: typeof automations }>;
  secrets: ActionConfigSecrets;
  advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
  logger: Pick<Logger, "debug" | "info" | "warn">;
}): Promise<{ migratedRows: number; movedValues: number }> {
  const lock = await advisoryLock.tryAcquire(
    "automation:action-config-secrets-backfill",
  );
  if (!lock) {
    logger.debug(
      "Action-config secrets backfill already running on another pod, skipping",
    );
    return { migratedRows: 0, movedValues: 0 };
  }

  let migratedRows = 0;
  let movedValues = 0;
  let leftRows = 0;
  try {
    const rows = await db
      .select({ id: automations.id })
      .from(automations);
    for (const { id } of rows) {
      try {
        await secrets.withLock(id, async () => {
          // Re-read inside the lock so a concurrent edit is never overwritten.
          const [row] = await db
            .select()
            .from(automations)
            .where(eq(automations.id, id));
          if (!row) return;
          const parsed = StoredAutomationDefinitionSchema.safeParse(row.definition);
          if (!parsed.success) return;
          const prepared = await secrets.prepare({
            automationId: id,
            definition: parsed.data,
            stored: parsed.data,
          });
          if (prepared.extracted === 0) return;
          await db
            .update(automations)
            .set({
              definition: prepared.definition,
            })
            .where(eq(automations.id, id));
          migratedRows++;
          movedValues += prepared.extracted;
        });
      } catch (error) {
        leftRows++;
        logger.warn(
          `Action-config secrets backfill: failed for automation ${id}, leaving as-is`,
          error,
        );
      }
    }
    if (migratedRows > 0) {
      logger.info(
        `Action-config secrets backfill: moved ${movedValues} inline secret value(s) from ${migratedRows} automation(s) into the internal secret store`,
      );
    }
    if (leftRows > 0) throw new Error(`${leftRows} automation(s) are left`);
  } finally {
    await lock.release();
  }
  return { migratedRows, movedValues };
}
