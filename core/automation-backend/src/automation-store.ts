/**
 * Drizzle-backed CRUD for the `automations` table plus the lookups the
 * dispatch engine needs (find by referenced trigger event, etc.).
 *
 * Returns are typed against the public `Automation` shape from
 * `@checkstack/automation-common`, with parsed `definition`.
 */
import { noLongerExistsText } from "@checkstack/common";
import { and, asc, eq, ilike, inArray, isNotNull, or, sql } from "drizzle-orm";
import {
  readScopeSql,
  type OutboxExecutor,
  type SafeDatabase,
  type ScopedQueryRunner,
} from "@checkstack/backend-api";
import type { Logger, ReadScope } from "@checkstack/common";
import { z } from "zod";
import {
  AutomationDefinitionSchema,
  StoredAutomationDefinitionSchema,
  type AutomationDefinition,
  type Automation,
  type AutomationStatus,
  type CreateAutomationInput,
  type UpdateAutomationInput,
} from "@checkstack/automation-common";

import { automations } from "./schema";
import type { LoadedAutomation } from "./dispatch/types";

type Schema = { automations: typeof automations };

/**
 * A row to create: the contract's create input (without the middleware-only
 * `teamId`), widened for trusted writers that go through the write service
 * (`automation-writes.ts`): GitOps may leave the service account unset and
 * stamps its origin marker.
 */
export type AutomationCreateRecord = Omit<CreateAutomationInput, "teamId" | "runAs"> & {
  runAs: string | null;
  /** Origin marker of a declaratively-managed automation (e.g. "gitops"). */
  managedBy?: string;
};

/**
 * A partial row update. `undefined` leaves a field unchanged; `null` clears a
 * nullable field (description, group, run-as, origin marker).
 */
export type AutomationUpdateRecord = Omit<UpdateAutomationInput, "runAs" | "description"> & {
  runAs?: string | null;
  description?: string | null;
  managedBy?: string | null;
};

/**
 * Runs INSIDE the write's transaction, after the write statement and as the
 * last thing in it. The caller records its `core.resource.*` outbox event
 * through `tx`, so the event commits or rolls back with the row. The store
 * decorators (secrets, latch cleanup) pass it through to the base store, which
 * owns the transaction.
 */
export type AutomationWrittenHook = (input: {
  tx: OutboxExecutor;
  automation: Automation;
}) => Promise<void>;

/** Like {@link AutomationWrittenHook} for a delete (no row remains). */
export type AutomationRemovedHook = (input: { tx: OutboxExecutor }) => Promise<void>;

export interface AutomationStore {
  /**
   * `options.id` lets a caller choose the row id up front (the action-config
   * secret channel keys extracted secrets by it before the row exists).
   * `options.onWritten` runs in the write's transaction (see
   * {@link AutomationWrittenHook}).
   */
  create(
    input: AutomationCreateRecord,
    options?: { id?: string; onWritten?: AutomationWrittenHook },
  ): Promise<Automation>;
  update(
    input: AutomationUpdateRecord,
    options?: { onWritten?: AutomationWrittenHook },
  ): Promise<Automation>;
  delete(id: string, options?: { onRemoved?: AutomationRemovedHook }): Promise<void>;
  toggle(
    id: string,
    enabled: boolean,
    options?: { onWritten?: AutomationWrittenHook },
  ): Promise<Automation>;
  getById(id: string): Promise<Automation | undefined>;
  list(filter?: {
    status?: AutomationStatus;
    group?: string;
    /** Case-insensitive substring match on name or description. */
    query?: string;
    /** Restrict to these automation ids (an empty array matches nothing). */
    ids?: readonly string[];
    /** The caller's read scope, applied in the query (before limit/offset). */
    scope?: ReadScope;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Automation[]; total: number }>;

  /**
   * Distinct, non-null group values across all automations, sorted
   * alphabetically. Powers the edit-page group picker suggestions.
   */
  listGroups(): Promise<string[]>;

  /**
   * Enabled automations that reference the given trigger event id in one
   * of their trigger declarations. Used by the trigger fan-in to fan an
   * incoming event out to the right automations.
   */
  findEnabledByTriggerEvent(eventId: string): Promise<LoadedAutomation[]>;

  /**
   * All enabled automations — used at boot to set up setup-backed
   * triggers (cron, interval, …).
   */
  listEnabled(): Promise<LoadedAutomation[]>;
}

/** Whether "If it is already running" means something else now. */
function runSettingsChanged({
  before,
  after,
}: {
  before: AutomationDefinition;
  after: AutomationDefinition;
}): boolean {
  return (
    before.mode !== after.mode ||
    before.max_runs !== after.max_runs ||
    before.concurrency_scope !== after.concurrency_scope
  );
}

function mapToAutomation(
  row: typeof automations.$inferSelect,
): Automation {
  const definition = StoredAutomationDefinitionSchema.parse(row.definition);
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    group: row.group ?? undefined,
    status: row.status === "disabled" ? "disabled" : "enabled",
    definition,
    runAs: row.runAsApplicationId ?? null,
    managedBy: row.managedBy ?? undefined,
    ...(row.skippedCount > 0 && row.lastSkippedAt
      ? { skippedEvents: { count: row.skippedCount, lastAt: row.lastSkippedAt } }
      : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createAutomationStore(
  db: SafeDatabase<Schema>,
  logger?: Pick<Logger, "warn">,
): AutomationStore {
  /**
   * The rows whose definition can be read. One that cannot must not take the
   * others down; the check at startup reports it as a problem.
   */
  const readable = <T>({
    rows,
    map,
  }: {
    rows: Array<typeof automations.$inferSelect>;
    map: (automation: Automation) => T;
  }): T[] =>
    rows.flatMap((row) => {
      const parsed = StoredAutomationDefinitionSchema.safeParse(row.definition);
      if (parsed.success) {
        return [map(mapToAutomation({ ...row, definition: parsed.data }))];
      }
      logger?.warn(
        `Automation ${row.id} (${row.name}) is skipped, its definition is invalid: ${z.prettifyError(parsed.error)}`,
      );
      return [];
    });

  const loadEnabled = async (): Promise<LoadedAutomation[]> =>
    readable({
      rows: await db
        .select()
        .from(automations)
        .where(eq(automations.status, "enabled")),
      map: ({ id, name, status, definition, runAs }) => ({
        id,
        name,
        status,
        definition,
        runAs: runAs ?? null,
      }),
    });

  /**
   * Run `write` on `db`, or - when a hook must record an outbox event with
   * the write - on one transaction that also runs the hook last.
   */
  const withHook = async <T>({
    hooked,
    write,
  }: {
    hooked: boolean;
    write: (runner: ScopedQueryRunner<Schema>) => Promise<T>;
  }): Promise<T> => (hooked ? db.transaction((tx) => write(tx)) : write(db));

  return {
    async create(input, options) {
      const parsedDefinition = AutomationDefinitionSchema.parse(
        input.definition,
      );
      return withHook({
        hooked: options?.onWritten !== undefined,
        write: async (runner) => {
          const [row] = await runner
            .insert(automations)
            .values({
              ...(options?.id === undefined ? {} : { id: options.id }),
              name: input.name,
              description: input.description ?? null,
              group: input.group ?? null,
              status: input.status,
              definition: parsedDefinition,
              runAsApplicationId: input.runAs,
              managedBy: input.managedBy ?? null,
            })
            .returning();
          if (!row) throw new Error("create: insert returned no rows");
          const automation = mapToAutomation(row);
          await options?.onWritten?.({ tx: runner as OutboxExecutor, automation });
          return automation;
        },
      });
    },

    async update(input, options) {
      const existing = await this.getById(input.id);
      if (!existing) {
        throw new Error(noLongerExistsText({ thing: "automation" }), {
          cause: { automationId: input.id },
        });
      }

      const set: Record<string, unknown> = { updatedAt: new Date() };
      if (input.name !== undefined) set.name = input.name;
      if (input.description !== undefined)
        set.description = input.description ?? null;
      // `null` clears the group, a string sets it; `undefined` leaves it.
      if (input.group !== undefined) set.group = input.group ?? null;
      if (input.status !== undefined) set.status = input.status;
      if (input.runAs !== undefined) set.runAsApplicationId = input.runAs;
      if (input.managedBy !== undefined) set.managedBy = input.managedBy;
      if (input.definition !== undefined) {
        const parsed = AutomationDefinitionSchema.parse(input.definition);
        set.definition = parsed;
        // The count of skipped events says something about these settings.
        if (runSettingsChanged({ before: existing.definition, after: parsed })) {
          set.skippedCount = 0;
          set.lastSkippedAt = null;
        }
      }

      return withHook({
        hooked: options?.onWritten !== undefined,
        write: async (runner) => {
          const [row] = await runner
            .update(automations)
            .set(set)
            .where(eq(automations.id, input.id))
            .returning();
          if (!row) {
            throw new Error(noLongerExistsText({ thing: "automation" }), {
              cause: { automationId: input.id },
            });
          }
          const automation = mapToAutomation(row);
          await options?.onWritten?.({ tx: runner as OutboxExecutor, automation });
          return automation;
        },
      });
    },

    async delete(id, options) {
      await withHook({
        hooked: options?.onRemoved !== undefined,
        write: async (runner) => {
          await runner.delete(automations).where(eq(automations.id, id));
          await options?.onRemoved?.({ tx: runner as OutboxExecutor });
        },
      });
    },

    async toggle(id, enabled, options) {
      const status: AutomationStatus = enabled ? "enabled" : "disabled";
      return withHook({
        hooked: options?.onWritten !== undefined,
        write: async (runner) => {
          const [row] = await runner
            .update(automations)
            .set({ status, updatedAt: new Date() })
            .where(eq(automations.id, id))
            .returning();
          if (!row) {
        throw new Error(noLongerExistsText({ thing: "automation" }), {
          cause: { automationId: id },
        });
      }
          const automation = mapToAutomation(row);
          await options?.onWritten?.({ tx: runner as OutboxExecutor, automation });
          return automation;
        },
      });
    },

    async getById(id) {
      const rows = await db
        .select()
        .from(automations)
        .where(eq(automations.id, id))
        .limit(1);
      const row = rows[0];
      return row ? mapToAutomation(row) : undefined;
    },

    async list(filter = {}) {
      const limit = filter.limit ?? 50;
      const offset = filter.offset ?? 0;

      const conditions = [];
      if (filter.status) conditions.push(eq(automations.status, filter.status));
      if (filter.group) conditions.push(eq(automations.group, filter.group));
      if (filter.ids) {
        conditions.push(
          filter.ids.length > 0
            ? inArray(automations.id, [...filter.ids])
            : sql`false`,
        );
      }
      if (filter.scope) {
        const scoped = readScopeSql({
          scope: filter.scope,
          column: automations.id,
        });
        if (scoped) conditions.push(scoped);
      }
      if (filter.query) {
        // Escape LIKE wildcards so the user's text matches literally.
        const pattern = `%${filter.query.replaceAll(/[\\%_]/g, String.raw`\$&`)}%`;
        conditions.push(
          or(
            ilike(automations.name, pattern),
            ilike(automations.description, pattern),
          ),
        );
      }
      const whereExpr =
        conditions.length > 0 ? and(...conditions) : undefined;

      // Pages only fit together in a fixed order; without one a changed row
      // moves, and a reader of all pages misses it or sees it twice.
      const order = [asc(sql`lower(${automations.name})`), asc(automations.id)];
      const rows = whereExpr
        ? await db
            .select()
            .from(automations)
            .where(whereExpr)
            .orderBy(...order)
            .limit(limit)
            .offset(offset)
        : await db
            .select()
            .from(automations)
            .orderBy(...order)
            .limit(limit)
            .offset(offset);

      const countRows = whereExpr
        ? await db
            .select({ c: sql<number>`count(*)::int` })
            .from(automations)
            .where(whereExpr)
        : await db
            .select({ c: sql<number>`count(*)::int` })
            .from(automations);

      return {
        items: readable({ rows, map: (automation) => automation }),
        total: countRows[0]?.c ?? 0,
      };
    },

    async listGroups() {
      const rows = await db
        .selectDistinct({ group: automations.group })
        .from(automations)
        .where(isNotNull(automations.group))
        .orderBy(automations.group);
      // `isNotNull` already filters NULLs; the guard narrows the type.
      return rows
        .map((r) => r.group)
        .filter((g): g is string => g !== null);
    },

    async findEnabledByTriggerEvent(eventId) {
      // The `definition.triggers` array is queried via JSONB containment.
      // We can't index the inner JSON cheaply without a generated column;
      // for v1 we filter in-memory across all enabled rows. Volume is
      // expected to be in the dozens or low hundreds.
      const enabled = await loadEnabled();
      return enabled.filter(({ definition }) =>
        definition.triggers.some((trigger) => trigger.event === eventId),
      );
    },

    listEnabled: loadEnabled,
  };
}
