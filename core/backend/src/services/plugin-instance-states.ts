import { hostname } from "node:os";
import type { SafeDatabase } from "@checkstack/backend-api";
import { and, eq, gt, lt, notInArray, sql } from "drizzle-orm";
import { platformInstances, pluginInstanceStates } from "../schema";

/**
 * How often an instance says it is alive and compares its plugins with the
 * shared table. The variable exists for tests that cannot wait half a minute.
 */
export const INSTANCE_HEARTBEAT_MS =
  Number(process.env.CHECKSTACK_INSTANCE_HEARTBEAT_MS) || 30_000;
/** An instance silent for this long is gone (three missed heartbeats). */
export const INSTANCE_STALE_MS = Math.max(INSTANCE_HEARTBEAT_MS * 3.5, 15_000);

/** What one instance made of one installed package. */
export interface PluginInstanceState {
  instanceId: string;
  hostname: string;
  pluginName: string;
  status: "running" | "failed";
  /** The version this is about: the one running, or the one that failed. */
  version: string;
  digest: string | null;
  /** The version still running after `version` failed to take over. */
  runningVersion: string | null;
  code: string | null;
  error: string | null;
  warnings: string[];
}

export type NewPluginInstanceState = Pick<
  PluginInstanceState,
  "pluginName" | "status" | "version"
> &
  Partial<
    Pick<
      PluginInstanceState,
      "digest" | "runningVersion" | "code" | "error" | "warnings"
    >
  >;

/** The shared record of which instance runs which plugin version. */
export interface PluginInstanceStates {
  readonly instanceId: string;
  /** Announce this instance and drop the ones that stopped answering. */
  heartbeat(): Promise<void>;
  /** Record what this instance made of a package. */
  set(state: NewPluginInstanceState): Promise<void>;
  /** Attach warnings to a package this instance recorded. */
  addWarnings(args: { pluginName: string; warnings: string[] }): Promise<void>;
  /** Keep only these packages of this instance. */
  retain(args: { pluginNames: readonly string[] }): Promise<void>;
  /** Ids of the instances answering right now, this one included. */
  liveInstances(): Promise<string[]>;
  /** What every live instance recorded. */
  list(): Promise<PluginInstanceState[]>;
  /** This process is going away. */
  leave(): Promise<void>;
}

/** Postgres-backed states: every instance reads the same answer. */
export function createPluginInstanceStates({
  db,
  instanceId,
}: {
  db: SafeDatabase<Record<string, unknown>>;
  instanceId: string;
}): PluginInstanceStates {
  // The DATABASE clock decides who is stale, so clock skew between hosts never
  // declares a live instance dead. Each heartbeat measures the difference.
  let clockOffsetMs = 0;
  const staleBefore = () =>
    new Date(Date.now() + clockOffsetMs - INSTANCE_STALE_MS);

  const announce = async () => {
    const [row] = await db
      .insert(platformInstances)
      .values({ id: instanceId, hostname: hostname() })
      .onConflictDoUpdate({
        target: [platformInstances.id],
        set: { lastSeenAt: sql`now()` },
      })
      .returning({ now: platformInstances.lastSeenAt });
    if (row) clockOffsetMs = row.now.getTime() - Date.now();
  };

  return {
    instanceId,
    async heartbeat() {
      await announce();
      await db
        .delete(platformInstances)
        .where(lt(platformInstances.lastSeenAt, staleBefore()));
    },
    async set(state) {
      // The row may have been dropped while this process was stalled.
      await announce();
      const values = {
        instanceId,
        pluginName: state.pluginName,
        status: state.status,
        version: state.version,
        digest: state.digest ?? null,
        runningVersion: state.runningVersion ?? null,
        code: state.code ?? null,
        error: state.error ?? null,
        warnings: state.warnings ?? [],
      };
      await db
        .insert(pluginInstanceStates)
        .values(values)
        .onConflictDoUpdate({
          target: [
            pluginInstanceStates.instanceId,
            pluginInstanceStates.pluginName,
          ],
          set: {
            ...values,
            // Not given: the same plugin still runs, so what it was warned
            // about still holds.
            warnings: state.warnings ?? sql`${pluginInstanceStates.warnings}`,
            updatedAt: sql`now()`,
          },
        });
    },
    async addWarnings({ pluginName, warnings }) {
      await db
        .update(pluginInstanceStates)
        .set({
          warnings: sql`${pluginInstanceStates.warnings} || ${JSON.stringify(warnings)}::jsonb`,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(pluginInstanceStates.instanceId, instanceId),
            eq(pluginInstanceStates.pluginName, pluginName),
          ),
        );
    },
    async retain({ pluginNames }) {
      await db
        .delete(pluginInstanceStates)
        .where(
          and(
            eq(pluginInstanceStates.instanceId, instanceId),
            pluginNames.length > 0
              ? notInArray(pluginInstanceStates.pluginName, [...pluginNames])
              : undefined,
          ),
        );
    },
    async liveInstances() {
      const rows = await db
        .select({ id: platformInstances.id })
        .from(platformInstances)
        .where(gt(platformInstances.lastSeenAt, staleBefore()));
      return rows.map((row) => row.id);
    },
    async list() {
      const rows = await db
        .select({
          instanceId: pluginInstanceStates.instanceId,
          hostname: platformInstances.hostname,
          pluginName: pluginInstanceStates.pluginName,
          status: pluginInstanceStates.status,
          version: pluginInstanceStates.version,
          digest: pluginInstanceStates.digest,
          runningVersion: pluginInstanceStates.runningVersion,
          code: pluginInstanceStates.code,
          error: pluginInstanceStates.error,
          warnings: pluginInstanceStates.warnings,
        })
        .from(pluginInstanceStates)
        .innerJoin(
          platformInstances,
          eq(platformInstances.id, pluginInstanceStates.instanceId),
        )
        .where(gt(platformInstances.lastSeenAt, staleBefore()));
      return rows.map((row) => ({
        ...row,
        status: row.status === "running" ? "running" : "failed",
      }));
    },
    async leave() {
      await db
        .delete(platformInstances)
        .where(eq(platformInstances.id, instanceId));
    },
  };
}
