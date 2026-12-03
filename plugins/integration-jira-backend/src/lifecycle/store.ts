/**
 * Durable state of the issue-lifecycle poller: per-watch cursors and
 * per-issue snapshots, in the plugin's own Postgres tables (shared by every
 * pod - see `.claude/rules/state-and-scale.md`).
 */
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "../schema";
import { issueSnapshotSchema, type IssueSnapshot } from "./issue-snapshot";

export interface WatchKey {
  connectionId: string;
  projectKey: string;
}

export interface PollCursor {
  cursor: Date;
  baselinedAt: Date;
  lastPolledAt: Date | null;
  /** Last issue id checked by the deletion sweep in progress (null = none). */
  sweepAfterIssueId: string | null;
  /** When the last full deletion sweep finished. */
  lastSweepCompletedAt: Date | null;
}

export interface IssueLifecycleStore {
  getCursor(watch: WatchKey): Promise<PollCursor | undefined>;
  saveCursor(
    args: WatchKey & { cursor: Date; baselinedAt: Date; polledAt: Date },
  ): Promise<void>;
  recordError(args: WatchKey & { error: string }): Promise<void>;
  saveSweepState(
    args: WatchKey & {
      sweepAfterIssueId: string | null;
      lastSweepCompletedAt: Date | null;
    },
  ): Promise<void>;
  /**
   * Issue ids snapshotted for a watch, ascending, after `afterIssueId`
   * (exclusive), at most `limit` - the deletion sweep's batches.
   */
  listSnapshotIds(
    args: WatchKey & { afterIssueId: string | null; limit: number },
  ): Promise<string[]>;
  deleteSnapshots(args: {
    connectionId: string;
    issueIds: ReadonlyArray<string>;
  }): Promise<void>;
  /** Stored snapshots of the given issues, keyed by issue id. */
  getSnapshots(args: {
    connectionId: string;
    issueIds: ReadonlyArray<string>;
  }): Promise<Map<string, IssueSnapshot>>;
  upsertSnapshots(args: {
    connectionId: string;
    snapshots: ReadonlyArray<IssueSnapshot>;
  }): Promise<void>;
}

export function createIssueLifecycleStore(
  db: SafeDatabase<typeof schema>,
): IssueLifecycleStore {
  const { jiraIssueSnapshots, jiraPollCursors } = schema;

  return {
    async getCursor({ connectionId, projectKey }) {
      const [row] = await db
        .select()
        .from(jiraPollCursors)
        .where(
          and(
            eq(jiraPollCursors.connectionId, connectionId),
            eq(jiraPollCursors.projectKey, projectKey),
          ),
        )
        .limit(1);
      if (!row) return;
      return {
        cursor: row.cursor,
        baselinedAt: row.baselinedAt,
        lastPolledAt: row.lastPolledAt,
        sweepAfterIssueId: row.sweepAfterIssueId,
        lastSweepCompletedAt: row.lastSweepCompletedAt,
      };
    },

    async saveCursor({ connectionId, projectKey, cursor, baselinedAt, polledAt }) {
      await db
        .insert(jiraPollCursors)
        .values({
          connectionId,
          projectKey,
          cursor,
          baselinedAt,
          lastPolledAt: polledAt,
          lastError: null,
        })
        .onConflictDoUpdate({
          target: [jiraPollCursors.connectionId, jiraPollCursors.projectKey],
          set: { cursor, baselinedAt, lastPolledAt: polledAt, lastError: null },
        });
    },

    async recordError({ connectionId, projectKey, error }) {
      await db
        .update(jiraPollCursors)
        .set({ lastError: error.slice(0, 2000) })
        .where(
          and(
            eq(jiraPollCursors.connectionId, connectionId),
            eq(jiraPollCursors.projectKey, projectKey),
          ),
        );
    },

    async saveSweepState({
      connectionId,
      projectKey,
      sweepAfterIssueId,
      lastSweepCompletedAt,
    }) {
      await db
        .update(jiraPollCursors)
        .set({ sweepAfterIssueId, lastSweepCompletedAt })
        .where(
          and(
            eq(jiraPollCursors.connectionId, connectionId),
            eq(jiraPollCursors.projectKey, projectKey),
          ),
        );
    },

    async listSnapshotIds({ connectionId, projectKey, afterIssueId, limit }) {
      const filters = [
        eq(jiraIssueSnapshots.connectionId, connectionId),
        eq(jiraIssueSnapshots.projectKey, projectKey),
      ];
      if (afterIssueId !== null) {
        filters.push(gt(jiraIssueSnapshots.issueId, afterIssueId));
      }
      const rows = await db
        .select({ issueId: jiraIssueSnapshots.issueId })
        .from(jiraIssueSnapshots)
        .where(and(...filters))
        .orderBy(asc(jiraIssueSnapshots.issueId))
        .limit(limit);
      return rows.map((r) => r.issueId);
    },

    async deleteSnapshots({ connectionId, issueIds }) {
      if (issueIds.length === 0) return;
      await db
        .delete(jiraIssueSnapshots)
        .where(
          and(
            eq(jiraIssueSnapshots.connectionId, connectionId),
            inArray(jiraIssueSnapshots.issueId, [...issueIds]),
          ),
        );
    },

    async getSnapshots({ connectionId, issueIds }) {
      const result = new Map<string, IssueSnapshot>();
      if (issueIds.length === 0) return result;
      const rows = await db
        .select({
          issueId: jiraIssueSnapshots.issueId,
          snapshot: jiraIssueSnapshots.snapshot,
        })
        .from(jiraIssueSnapshots)
        .where(
          and(
            eq(jiraIssueSnapshots.connectionId, connectionId),
            inArray(jiraIssueSnapshots.issueId, [...issueIds]),
          ),
        );
      for (const row of rows) {
        // A row written by an older snapshot shape is treated as unknown
        // (re-baselined silently) rather than crashing the poll.
        const parsed = issueSnapshotSchema.safeParse(row.snapshot);
        if (parsed.success) result.set(row.issueId, parsed.data);
      }
      return result;
    },

    async upsertSnapshots({ connectionId, snapshots }) {
      if (snapshots.length === 0) return;
      await db
        .insert(jiraIssueSnapshots)
        .values(
          snapshots.map((s) => ({
            connectionId,
            issueId: s.issueId,
            issueKey: s.issueKey,
            projectKey: s.projectKey,
            snapshot: s,
            jiraUpdatedAt: new Date(s.updatedAt),
          })),
        )
        .onConflictDoUpdate({
          target: [jiraIssueSnapshots.connectionId, jiraIssueSnapshots.issueId],
          set: {
            issueKey: sql`excluded.issue_key`,
            projectKey: sql`excluded.project_key`,
            snapshot: sql`excluded.snapshot`,
            jiraUpdatedAt: sql`excluded.jira_updated_at`,
            lastSeenAt: sql`now()`,
          },
        });
    },
  };
}
