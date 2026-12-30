import {
  mergePartialUpdate,
} from "@checkstack/common";
import {
  readScopeSql,
  type ScopedQueryRunner,
} from "@checkstack/backend-api";
import { eq } from "drizzle-orm";
import {
  TraceStreamConfigSchema,
  type TraceStream,
} from "@checkstack/tracestream-common";
import * as schema from "../../schema";
import { traceStreams } from "../../schema";
import type { StreamStore } from "../ports";

type Runner = ScopedQueryRunner<typeof schema>;

type StreamRow = typeof traceStreams.$inferSelect;

function mapRow(row: StreamRow): TraceStream {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    environmentId: row.environmentId,
    config: TraceStreamConfigSchema.parse(row.config ?? {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createStreamStore({ runner }: { runner: Runner }): StreamStore {
  return {
    async listPolicies() {
      const rows = await runner
        .select({ id: traceStreams.id, config: traceStreams.config })
        .from(traceStreams);
      return rows.map((row) => ({
        streamId: row.id,
        config: TraceStreamConfigSchema.parse(row.config ?? {}),
      }));
    },

    async list({ scope } = {}) {
      const rows = await runner
        .select()
        .from(traceStreams)
        .where(scope ? readScopeSql({ scope, column: traceStreams.id }) : undefined);
      return rows.map((row) => mapRow(row));
    },

    async listForPicker({ scope } = {}) {
      return runner
        .select({ id: traceStreams.id, name: traceStreams.name })
        .from(traceStreams)
        .where(scope ? readScopeSql({ scope, column: traceStreams.id }) : undefined);
    },

    async listForScope() {
      return runner
        .select({
          id: traceStreams.id,
          name: traceStreams.name,
          environmentId: traceStreams.environmentId,
        })
        .from(traceStreams);
    },

    async get({ id }) {
      const [row] = await runner
        .select()
        .from(traceStreams)
        .where(eq(traceStreams.id, id))
        .limit(1);
      return row ? mapRow(row) : null;
    },

    async lock({ id }) {
      // A row lock is only held by a transaction: the flush runner is one.
      const rows = await runner
        .select({ id: traceStreams.id })
        .from(traceStreams)
        .where(eq(traceStreams.id, id))
        .for("key share");
      return rows.length > 0;
    },

    async create({ name, description, environmentId, config }) {
      const id = crypto.randomUUID();
      const now = new Date();
      const parsed = TraceStreamConfigSchema.parse(config ?? {});
      const [row] = await runner
        .insert(traceStreams)
        .values({
          id,
          name,
          description: description ?? null,
          environmentId: environmentId ?? null,
          config: parsed,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return mapRow(row);
    },

    async update({ id, name, description, environmentId, config }) {
      const [existing] = await runner
        .select()
        .from(traceStreams)
        .where(eq(traceStreams.id, id))
        .limit(1);
      if (!existing) return null;
      // Merge the partial config over the stored policy, then re-parse so every
      // field stays defaulted and validated.
      const nextConfig = config
        ? TraceStreamConfigSchema.parse(
            mergePartialUpdate({
              schema: TraceStreamConfigSchema,
              current: existing.config,
              update: config,
            }),
          )
        : existing.config;
      const [row] = await runner
        .update(traceStreams)
        .set({
          ...(name === undefined ? {} : { name }),
          ...(description === undefined
            ? {}
            : { description: description ?? null }),
          ...(environmentId === undefined
            ? {}
            : { environmentId: environmentId ?? null }),
          config: nextConfig,
          updatedAt: new Date(),
        })
        .where(eq(traceStreams.id, id))
        .returning();
      return row ? mapRow(row) : null;
    },

    async delete({ id }) {
      const removed = await runner
        .delete(traceStreams)
        .where(eq(traceStreams.id, id))
        .returning({ id: traceStreams.id });
      return removed.length > 0;
    },
  };
}
