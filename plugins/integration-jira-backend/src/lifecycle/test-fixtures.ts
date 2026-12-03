/** Shared builders for the issue-lifecycle tests. */
import type { IssueSnapshot } from "./issue-snapshot";
import type { IssueLifecycleStore, PollCursor, WatchKey } from "./store";

export function snapshot(overrides: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    issueId: "10001",
    issueKey: "OPS-1",
    projectKey: "OPS",
    summary: "Database is slow",
    status: "To Do",
    statusCategory: "new",
    issueType: "Bug",
    labels: [],
    components: [],
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

/** Jira's colon-less offset timestamp format. */
function jiraTime(iso: string): string {
  return iso.replace("Z", "+0000");
}

/** A raw Jira search hit, as the REST API returns it. */
export function rawIssue(s: IssueSnapshot): Record<string, unknown> {
  return {
    id: s.issueId,
    key: s.issueKey,
    fields: {
      summary: s.summary,
      status: {
        name: s.status,
        statusCategory: { key: s.statusCategory },
      },
      labels: s.labels,
      components: s.components.map((name) => ({ name })),
      issuetype: { name: s.issueType },
      priority: s.priority ? { name: s.priority } : null,
      assignee: s.assignee ? { displayName: s.assignee } : null,
      created: jiraTime(s.createdAt),
      updated: jiraTime(s.updatedAt),
    },
  };
}

function key(w: WatchKey): string {
  return `${w.connectionId}|${w.projectKey}`;
}

/** In-memory IssueLifecycleStore. */
export function createFakeStore(): IssueLifecycleStore & {
  cursors: Map<string, PollCursor>;
  snapshots: Map<string, IssueSnapshot>;
  errors: string[];
} {
  const cursors = new Map<string, PollCursor>();
  const snapshots = new Map<string, IssueSnapshot>();
  const errors: string[] = [];
  return {
    cursors,
    snapshots,
    errors,
    async getCursor(w) {
      return cursors.get(key(w));
    },
    async saveCursor({ connectionId, projectKey, cursor, baselinedAt, polledAt }) {
      const existing = cursors.get(key({ connectionId, projectKey }));
      cursors.set(key({ connectionId, projectKey }), {
        cursor,
        baselinedAt,
        lastPolledAt: polledAt,
        sweepAfterIssueId: existing?.sweepAfterIssueId ?? null,
        lastSweepCompletedAt: existing?.lastSweepCompletedAt ?? null,
      });
    },
    async saveSweepState({ connectionId, projectKey, sweepAfterIssueId, lastSweepCompletedAt }) {
      const existing = cursors.get(key({ connectionId, projectKey }));
      if (!existing) return;
      cursors.set(key({ connectionId, projectKey }), {
        ...existing,
        sweepAfterIssueId,
        lastSweepCompletedAt,
      });
    },
    async listSnapshotIds({ connectionId, projectKey, afterIssueId, limit }) {
      return [...snapshots.entries()]
        .filter(([k, s]) => k.startsWith(`${connectionId}|`) && s.projectKey === projectKey)
        .map(([, s]) => s.issueId)
        .filter((id) => afterIssueId === null || id > afterIssueId)
        .toSorted()
        .slice(0, limit);
    },
    async deleteSnapshots({ connectionId, issueIds }) {
      for (const id of issueIds) snapshots.delete(`${connectionId}|${id}`);
    },
    async recordError({ error }) {
      errors.push(error);
    },
    async getSnapshots({ connectionId, issueIds }) {
      const result = new Map<string, IssueSnapshot>();
      for (const id of issueIds) {
        const s = snapshots.get(`${connectionId}|${id}`);
        if (s) result.set(id, s);
      }
      return result;
    },
    async upsertSnapshots({ connectionId, snapshots: list }) {
      for (const s of list) snapshots.set(`${connectionId}|${s.issueId}`, s);
    },
  };
}
