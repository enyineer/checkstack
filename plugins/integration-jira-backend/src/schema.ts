import {
  pgTable,
  text,
  timestamp,
  jsonb,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";
import type { IssueSnapshot } from "./lifecycle/issue-snapshot";

/**
 * Last observed state of every issue in a watched (connection, project).
 *
 * The issue-lifecycle poller diffs a freshly fetched issue against this row
 * to derive what changed (labels / components / status) - Jira's search API
 * only returns current state. Shared, durable storage so every pod (whichever
 * claims the poll job) sees the same previous state.
 */
export const jiraIssueSnapshots = pgTable(
  "jira_issue_snapshots",
  {
    connectionId: text("connection_id").notNull(),
    issueId: text("issue_id").notNull(),
    issueKey: text("issue_key").notNull(),
    projectKey: text("project_key").notNull(),
    /** The full normalized snapshot (see `issueSnapshotSchema`). */
    snapshot: jsonb("snapshot").$type<IssueSnapshot>().notNull(),
    /** Jira's `updated` timestamp of the stored snapshot. */
    jiraUpdatedAt: timestamp("jira_updated_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.connectionId, t.issueId] }),
    index("jira_issue_snapshots_project_idx").on(t.connectionId, t.projectKey),
  ],
);

/**
 * Per watched (connection, project) poll cursor: the newest Jira `updated`
 * timestamp already processed. A row's existence also marks the watch as
 * baselined (initial snapshot import done, so pre-existing issues don't fire
 * as "created").
 */
export const jiraPollCursors = pgTable(
  "jira_poll_cursors",
  {
    connectionId: text("connection_id").notNull(),
    projectKey: text("project_key").notNull(),
    /** Newest Jira `updated` timestamp processed so far. */
    cursor: timestamp("cursor", { withTimezone: true }).notNull(),
    /** When the watch was baselined; issues created before it are not "new". */
    baselinedAt: timestamp("baselined_at", { withTimezone: true }).notNull(),
    lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
    lastError: text("last_error"),
    /**
     * Deletion sweep progress: the last issue id checked in the sweep that is
     * in progress (null = no sweep in progress).
     */
    sweepAfterIssueId: text("sweep_after_issue_id"),
    /** When the last full deletion sweep finished. */
    lastSweepCompletedAt: timestamp("last_sweep_completed_at", {
      withTimezone: true,
    }),
  },
  (t) => [primaryKey({ columns: [t.connectionId, t.projectKey] })],
);
