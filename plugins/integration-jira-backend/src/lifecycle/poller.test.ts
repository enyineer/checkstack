import { describe, it, expect, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { IssueSnapshot } from "./issue-snapshot";
import {
  BASELINE_LOOKBACK_DAYS,
  classifyIssue,
  MAX_ISSUES_PER_POLL,
  pollWatch,
  runPollTick,
  STALE_WATCH_MS,
  SWEEP_BATCH_PER_TICK,
  SWEEP_INTERVAL_MS,
  type IssuePageSource,
} from "./poller";
import type { IssueChangedPayload } from "./triggers";
import { createFakeStore, rawIssue, snapshot } from "./test-fixtures";

const WATCH = { connectionId: "conn-1", projectKey: "OPS" };
const T0 = new Date("2026-12-01T12:00:00.000Z");
const minutesAfter = (base: Date, m: number) => new Date(base.getTime() + m * 60_000);

/** A fake Jira that serves a fixed issue list, paged by `pageSize`. */
function fakeJira({
  issues,
  pageSize = 100,
  world,
}: {
  issues: IssueSnapshot[];
  pageSize?: number;
  /** Every issue that still exists (bulk fetch by id). Defaults to `issues`. */
  world?: IssueSnapshot[];
}): IssuePageSource & { jqls: string[]; fetchedIds: string[][] } {
  const jqls: string[] = [];
  const fetchedIds: string[][] = [];
  return {
    jqls,
    fetchedIds,
    async getIssuesByIds(ids) {
      fetchedIds.push([...ids]);
      const all = world ?? issues;
      return {
        issues: all.filter((s) => ids.includes(s.issueId)).map((s) => rawIssue(s)),
      };
    },
    async searchIssuesPage({ jql, next }) {
      jqls.push(jql);
      const start = next ? Number(next) : 0;
      const page = issues.slice(start, start + pageSize);
      const end = start + page.length;
      return {
        issues: page.map((s) => rawIssue(s)),
        next: end < issues.length ? String(end) : undefined,
      };
    },
  };
}

async function poll({
  store,
  issues,
  now,
  pageSize,
  world,
}: {
  store: ReturnType<typeof createFakeStore>;
  issues: IssueSnapshot[];
  now: Date;
  pageSize?: number;
  world?: IssueSnapshot[];
}) {
  const emitted: IssueChangedPayload[] = [];
  const client = fakeJira({ issues, pageSize, world });
  const result = await pollWatch({
    watch: WATCH,
    client,
    store,
    baseUrl: "https://acme.atlassian.net",
    emit: async (p) => {
      emitted.push(p);
    },
    now,
    logger: createMockLogger(),
  });
  return { emitted, result, jqls: client.jqls, fetchedIds: client.fetchedIds };
}

describe("pollWatch baseline", () => {
  it("imports existing issues silently on first sight and sets the cursor", async () => {
    const store = createFakeStore();
    const existing = snapshot({ labels: ["checkstack"], updatedAt: "2026-11-30T00:00:00.000Z" });
    const { emitted, result, jqls } = await poll({ store, issues: [existing], now: T0 });

    expect(emitted).toEqual([]);
    expect(result).toEqual({ mode: "baseline", processed: 1, emitted: 0, deleted: 0 });
    expect(jqls[0]).toBe(
      `project = "OPS" AND updated >= -${BASELINE_LOOKBACK_DAYS}d ORDER BY updated ASC`,
    );
    expect(store.snapshots.get("conn-1|10001")).toEqual(existing);
    expect(store.cursors.get("conn-1|OPS")).toEqual({
      cursor: T0,
      baselinedAt: T0,
      lastPolledAt: T0,
      sweepAfterIssueId: null,
      lastSweepCompletedAt: null,
    });
  });

  it("re-baselines silently when the watch went stale", async () => {
    const store = createFakeStore();
    await poll({ store, issues: [], now: T0 });
    const later = new Date(T0.getTime() + STALE_WATCH_MS + 60_000);
    const changed = snapshot({
      labels: ["checkstack"],
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: later.toISOString(),
    });
    const { emitted, result } = await poll({ store, issues: [changed], now: later });
    expect(result.mode).toBe("baseline");
    expect(emitted).toEqual([]);
  });
});

describe("pollWatch incremental", () => {
  async function baselined(issues: IssueSnapshot[] = []) {
    const store = createFakeStore();
    await poll({ store, issues, now: T0 });
    return store;
  }

  it("uses a timezone-safe relative window with overlap", async () => {
    const store = await baselined();
    const { jqls } = await poll({ store, issues: [], now: minutesAfter(T0, 5) });
    expect(jqls[0]).toBe(`project = "OPS" AND updated >= -7m ORDER BY updated ASC`);
  });

  it("emits `created` for an issue created after the baseline", async () => {
    const store = await baselined();
    const created = snapshot({
      issueKey: "OPS-2",
      issueId: "10002",
      createdAt: minutesAfter(T0, 1).toISOString(),
      updatedAt: minutesAfter(T0, 1).toISOString(),
    });
    const { emitted } = await poll({ store, issues: [created], now: minutesAfter(T0, 2) });
    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe("created");
    expect(emitted[0].previous).toBeNull();
    expect(emitted[0].issueKey).toBe("OPS-2");
    expect(store.snapshots.get("conn-1|10002")).toEqual(created);
  });

  it("emits `updated` with the diff when a label is added", async () => {
    const before = snapshot({ updatedAt: "2026-11-30T00:00:00.000Z" });
    const store = await baselined([before]);
    const after = { ...before, labels: ["checkstack"], updatedAt: minutesAfter(T0, 1).toISOString() };
    const { emitted } = await poll({ store, issues: [after], now: minutesAfter(T0, 2) });
    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe("updated");
    expect(emitted[0].previous).toEqual(before);
    expect(emitted[0].changes.labelsAdded).toEqual(["checkstack"]);
    expect(store.snapshots.get("conn-1|10001")).toEqual(after);
  });

  it("does not re-emit an issue already processed in an overlapping window", async () => {
    const before = snapshot({ updatedAt: "2026-11-30T00:00:00.000Z" });
    const store = await baselined([before]);
    const after = { ...before, labels: ["checkstack"], updatedAt: minutesAfter(T0, 1).toISOString() };
    await poll({ store, issues: [after], now: minutesAfter(T0, 2) });
    const { emitted } = await poll({ store, issues: [after], now: minutesAfter(T0, 3) });
    expect(emitted).toEqual([]);
  });

  it("stays silent when only untracked fields changed (e.g. a comment)", async () => {
    const before = snapshot({ updatedAt: "2026-11-30T00:00:00.000Z" });
    const store = await baselined([before]);
    const commented = { ...before, updatedAt: minutesAfter(T0, 1).toISOString() };
    const { emitted } = await poll({ store, issues: [commented], now: minutesAfter(T0, 2) });
    expect(emitted).toEqual([]);
    // ...but the snapshot advances so the next real change diffs correctly.
    expect(store.snapshots.get("conn-1|10001")?.updatedAt).toBe(commented.updatedAt);
  });

  it("snapshots an old issue outside the baseline silently, then diffs its next change", async () => {
    const store = await baselined();
    const old = snapshot({
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: minutesAfter(T0, 1).toISOString(),
    });
    const first = await poll({ store, issues: [old], now: minutesAfter(T0, 2) });
    expect(first.emitted).toEqual([]);

    const labelled = { ...old, labels: ["checkstack"], updatedAt: minutesAfter(T0, 3).toISOString() };
    const second = await poll({ store, issues: [labelled], now: minutesAfter(T0, 4) });
    expect(second.emitted).toHaveLength(1);
    expect(second.emitted[0].changes.labelsAdded).toEqual(["checkstack"]);
  });

  it("caps one poll and resumes from the newest processed issue", async () => {
    const store = await baselined();
    const many = Array.from({ length: MAX_ISSUES_PER_POLL + 50 }, (_, i) =>
      snapshot({
        issueId: String(20_000 + i),
        issueKey: `OPS-${100 + i}`,
        createdAt: minutesAfter(T0, 1).toISOString(),
        updatedAt: new Date(minutesAfter(T0, 1).getTime() + i * 1000).toISOString(),
      }),
    );
    const now = minutesAfter(T0, 30);
    const { emitted } = await poll({ store, issues: many, now });
    expect(emitted).toHaveLength(MAX_ISSUES_PER_POLL);
    const cursor = store.cursors.get("conn-1|OPS")?.cursor;
    expect(cursor?.toISOString()).toBe(many[MAX_ISSUES_PER_POLL - 1].updatedAt);
    expect(cursor && cursor < now).toBe(true);
  });

  it("does not save a snapshot when emitting fails (at-least-once)", async () => {
    const before = snapshot({ updatedAt: "2026-11-30T00:00:00.000Z" });
    const store = await baselined([before]);
    const after = { ...before, labels: ["x"], updatedAt: minutesAfter(T0, 1).toISOString() };
    await expect(
      pollWatch({
        watch: WATCH,
        client: fakeJira({ issues: [after] }),
        store,
        baseUrl: "https://acme.atlassian.net",
        emit: async () => {
          throw new Error("bus down");
        },
        now: minutesAfter(T0, 2),
        logger: createMockLogger(),
      }),
    ).rejects.toThrow("bus down");
    expect(store.snapshots.get("conn-1|10001")).toEqual(before);
    expect(store.cursors.get("conn-1|OPS")?.cursor).toEqual(T0);
  });
});

describe("pollWatch deletion sweep", () => {
  async function baselined(issues: IssueSnapshot[]) {
    const store = createFakeStore();
    await poll({ store, issues, now: T0 });
    return store;
  }

  it("emits `deleted` with the last known state and forgets the issue", async () => {
    const gone = snapshot({ labels: ["checkstack"], updatedAt: "2026-11-30T00:00:00.000Z" });
    const store = await baselined([gone]);
    const { emitted, result } = await poll({
      store,
      issues: [],
      world: [],
      now: minutesAfter(T0, 1),
    });
    expect(result.deleted).toBe(1);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe("deleted");
    expect(emitted[0].issue).toEqual(gone);
    expect(emitted[0].previous).toEqual(gone);
    expect(emitted[0].changes.fields).toEqual([]);
    expect(store.snapshots.has("conn-1|10001")).toBe(false);
  });

  it("diffs an issue moved to another project (it never shows in this project's search)", async () => {
    const before = snapshot({ updatedAt: "2026-11-30T00:00:00.000Z" });
    const store = await baselined([before]);
    const moved = {
      ...before,
      issueKey: "SUP-7",
      projectKey: "SUP",
      updatedAt: minutesAfter(T0, 1).toISOString(),
    };
    const { emitted } = await poll({ store, issues: [], world: [moved], now: minutesAfter(T0, 2) });
    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe("updated");
    expect(emitted[0].previous?.projectKey).toBe("OPS");
    expect(emitted[0].issue.projectKey).toBe("SUP");
  });

  it("sweeps in batches across ticks and then waits for the sweep interval", async () => {
    const many = Array.from({ length: SWEEP_BATCH_PER_TICK + 20 }, (_, i) =>
      snapshot({ issueId: String(30_000 + i), issueKey: `OPS-${i}`, updatedAt: "2026-11-30T00:00:00.000Z" }),
    );
    const store = await baselined(many);

    const first = await poll({ store, issues: [], world: many, now: minutesAfter(T0, 1) });
    expect(first.fetchedIds.flat()).toHaveLength(SWEEP_BATCH_PER_TICK);
    expect(store.cursors.get("conn-1|OPS")?.sweepAfterIssueId).toBe(String(30_000 + SWEEP_BATCH_PER_TICK - 1));

    const second = await poll({ store, issues: [], world: many, now: minutesAfter(T0, 2) });
    expect(second.fetchedIds.flat()).toHaveLength(20);
    expect(store.cursors.get("conn-1|OPS")?.sweepAfterIssueId).toBeNull();
    expect(store.cursors.get("conn-1|OPS")?.lastSweepCompletedAt).toEqual(minutesAfter(T0, 2));

    const idle = await poll({ store, issues: [], world: many, now: minutesAfter(T0, 3) });
    expect(idle.fetchedIds).toEqual([]);

    const due = await poll({
      store,
      issues: [],
      world: many,
      now: new Date(minutesAfter(T0, 2).getTime() + SWEEP_INTERVAL_MS),
    });
    expect(due.fetchedIds.flat()).toHaveLength(SWEEP_BATCH_PER_TICK);
    expect(due.emitted).toEqual([]);
  });
});

describe("classifyIssue", () => {
  it("skips an issue whose updated timestamp is unchanged", () => {
    const s = snapshot();
    expect(classifyIssue({ previous: s, current: s, baselinedAt: T0 })).toEqual({
      emit: undefined,
      store: false,
    });
  });
});

describe("runPollTick", () => {
  it("polls every watch, skips locked ones and isolates failures", async () => {
    const store = createFakeStore();
    const polled: string[] = [];
    const release = mock(async () => {});
    await runPollTick({
      listWatches: async () => [
        { connectionId: "ok", projectKey: "A" },
        { connectionId: "locked", projectKey: "B" },
        { connectionId: "broken", projectKey: "C" },
        { connectionId: "missing", projectKey: "D" },
      ],
      loadClient: async (connectionId) => {
        if (connectionId === "missing") return { error: "Jira connection not found" };
        return {
          baseUrl: "https://acme.atlassian.net",
          client: {
            async searchIssuesPage() {
              if (connectionId === "broken") throw new Error("401 Unauthorized");
              polled.push(connectionId);
              return { issues: [] };
            },
            async getIssuesByIds() {
              return { issues: [] };
            },
          },
        };
      },
      store,
      tryLock: async (key) => (key.includes(":locked:") ? null : { release }),
      emit: async () => {},
      logger: createMockLogger(),
      now: () => T0,
    });

    expect(polled).toEqual(["ok"]);
    expect(store.errors).toEqual(["401 Unauthorized"]);
    // Every acquired lock is released, including after a failure.
    expect(release).toHaveBeenCalledTimes(3);
  });
});
