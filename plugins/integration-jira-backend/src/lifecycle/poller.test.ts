import { describe, it, expect, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { IssueSnapshot } from "./issue-snapshot";
import {
  BASELINE_LOOKBACK_DAYS,
  BASELINE_MAX_ISSUES,
  classifyIssue,
  MAX_ISSUES_PER_POLL,
  MAX_PAGES_PER_QUERY,
  pollWatch,
  runPollTick,
  STALE_WATCH_MS,
  SWEEP_BATCH_PER_TICK,
  SWEEP_INTERVAL_MS,
  type IssuePageSource,
} from "./poller";
import { isIssueUnmatched, issueLifecyclePhase, type IssueChangedPayload } from "./triggers";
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

/** A fake Jira that applies the poller's relative window and sort order. */
function searchingJira({
  issues,
  now,
}: {
  issues: IssueSnapshot[];
  now: Date;
}): IssuePageSource {
  return {
    async getIssuesByIds(ids) {
      return { issues: issues.filter((s) => ids.includes(s.issueId)).map((s) => rawIssue(s)) };
    },
    async searchIssuesPage({ jql, next }) {
      const window = /updated >= -(\d+)([md]) ORDER BY updated (ASC|DESC)$/.exec(jql);
      if (!window) throw new Error(`Unexpected JQL: ${jql}`);
      const unitMs = window[2] === "d" ? 86_400_000 : 60_000;
      const from = now.getTime() - Number(window[1]) * unitMs;
      const sign = window[3] === "ASC" ? 1 : -1;
      const hits = issues
        .filter((s) => Date.parse(s.updatedAt) >= from && Date.parse(s.updatedAt) <= now.getTime())
        .toSorted((a, b) => sign * a.updatedAt.localeCompare(b.updatedAt));
      const start = next ? Number(next) : 0;
      const end = start + 100;
      return {
        issues: hits.slice(start, end).map((s) => rawIssue(s)),
        next: end < hits.length ? String(end) : undefined,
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
      `project = "OPS" AND updated >= -${BASELINE_LOOKBACK_DAYS}d ORDER BY updated DESC`,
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

describe("pollWatch with many issues", () => {
  const run = async ({
    store,
    issues,
    now,
  }: {
    store: ReturnType<typeof createFakeStore>;
    issues: IssueSnapshot[];
    now: Date;
  }) => {
    const emitted: IssueChangedPayload[] = [];
    await pollWatch({
      watch: WATCH,
      client: searchingJira({ issues, now }),
      store,
      baseUrl: "https://acme.atlassian.net",
      emit: async (p) => {
        emitted.push(p);
      },
      now,
      logger: createMockLogger(),
    });
    return emitted;
  };

  it("gets past a mass edit that is larger than one poll", async () => {
    const store = createFakeStore();
    await run({ store, issues: [], now: T0 });
    // 700 issues within 70 seconds: more than one poll handles, all of them
    // inside the overlap of the next windows.
    const edited = Array.from({ length: MAX_ISSUES_PER_POLL + 200 }, (_, i) =>
      snapshot({
        issueId: String(20_000 + i),
        issueKey: `OPS-${100 + i}`,
        createdAt: minutesAfter(T0, 1).toISOString(),
        updatedAt: new Date(minutesAfter(T0, 1).getTime() + i * 100).toISOString(),
      }),
    );
    const later = snapshot({
      issueId: "30000",
      issueKey: "OPS-5000",
      createdAt: minutesAfter(T0, 5).toISOString(),
      updatedAt: minutesAfter(T0, 5).toISOString(),
    });
    const seen: string[] = [];
    for (let minute = 3; minute <= 7; minute++) {
      const emitted = await run({ store, issues: [...edited, later], now: minutesAfter(T0, minute) });
      seen.push(...emitted.map((p) => p.issueKey));
    }
    expect(seen).toHaveLength(edited.length + 1);
    expect(seen).toContain("OPS-5000");
    expect(store.cursors.get("conn-1|OPS")?.cursor).toEqual(minutesAfter(T0, 7));
  });

  it.each([
    { jira: "repeats a page", next: () => "same", pages: 2 },
    { jira: "never ends", next: (page: number) => String(page), pages: MAX_PAGES_PER_QUERY },
  ])("stops when Jira $jira, and goes on from there next time", async ({ next, pages }) => {
    const store = createFakeStore();
    await run({ store, issues: [], now: T0 });
    const known = snapshot({ updatedAt: minutesAfter(T0, 1).toISOString() });
    const logger = createMockLogger();
    let asked = 0;
    await pollWatch({
      watch: WATCH,
      client: {
        getIssuesByIds: async () => ({ issues: [rawIssue(known)] }),
        searchIssuesPage: async () => {
          asked++;
          // Ends the test, not the poll, if nothing else does.
          if (asked > MAX_PAGES_PER_QUERY + 1) throw new Error("reads on and on");
          return { issues: [rawIssue(known)], next: next(asked) };
        },
      },
      store,
      baseUrl: "https://acme.atlassian.net",
      emit: async () => {},
      now: minutesAfter(T0, 5),
      logger,
    });
    expect(asked).toBe(pages);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    // Not `now`: what was not read must stay inside the next window.
    expect(store.cursors.get("conn-1|OPS")?.cursor).toEqual(minutesAfter(T0, 1));
  });

  it("baselines the most recently updated issues when there are too many", async () => {
    const store = createFakeStore();
    const issues = Array.from({ length: BASELINE_MAX_ISSUES + 100 }, (_, i) =>
      snapshot({
        issueId: String(40_000 + i),
        issueKey: `OPS-${i}`,
        createdAt: "2026-10-01T00:00:00.000Z",
        updatedAt: new Date(T0.getTime() - (i + 1) * 60_000).toISOString(),
      }),
    );
    await run({ store, issues, now: T0 });
    expect(store.snapshots.size).toBe(BASELINE_MAX_ISSUES);

    // The most active issue is known, so its first change is reported.
    const labeled = { ...issues[0]!, labels: ["checkstack"], updatedAt: minutesAfter(T0, 1).toISOString() };
    const emitted = await run({ store, issues: [labeled, ...issues.slice(1)], now: minutesAfter(T0, 2) });
    expect(emitted.map((p) => p.changes.labelsAdded)).toEqual([["checkstack"]]);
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

    const labeled = { ...old, labels: ["checkstack"], updatedAt: minutesAfter(T0, 3).toISOString() };
    const second = await poll({ store, issues: [labeled], now: minutesAfter(T0, 4) });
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
    // Once under the key earlier runs know, once under the new one.
    expect(emitted.map((p) => p.contextKey)).toEqual(["conn-1:OPS-1", "conn-1:SUP-7"]);
    for (const p of emitted) {
      expect(p.event).toBe("updated");
      expect(p.issueKey).toBe("SUP-7");
      expect(p.previous?.projectKey).toBe("OPS");
      expect(p.issue.projectKey).toBe("SUP");
    }
  });

  it("closes a moved issue under its old key and opens it under the new one", async () => {
    const before = snapshot({ updatedAt: "2026-11-30T00:00:00.000Z" });
    const store = await baselined([before]);
    const moved = {
      ...before,
      issueKey: "SUP-7",
      projectKey: "SUP",
      updatedAt: minutesAfter(T0, 1).toISOString(),
    };
    const { emitted } = await poll({ store, issues: [], world: [moved], now: minutesAfter(T0, 2) });
    const phases = (projectKey: string) =>
      emitted.flatMap((p) => {
        const lifecycle = issueLifecyclePhase(p, { connectionId: "conn-1", projectKey });
        return lifecycle ? [{ lifecycle, contextKey: p.contextKey }] : [];
      });
    expect(phases("OPS")).toEqual([{ lifecycle: "closed", contextKey: "conn-1:OPS-1" }]);
    expect(phases("SUP")).toEqual([{ lifecycle: "opened", contextKey: "conn-1:SUP-7" }]);
    expect(
      emitted.filter((p) => isIssueUnmatched(p, { connectionId: "conn-1", projectKey: "OPS" })),
    ).toHaveLength(1);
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
