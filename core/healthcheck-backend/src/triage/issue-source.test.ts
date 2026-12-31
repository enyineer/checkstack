import { describe, it, expect, mock } from "bun:test";
import { type HealthcheckSignalStatuses } from "@checkstack/healthcheck-common";
import { createTriageChangeNotifier } from "@checkstack/triage-backend-api";
import {
  applyOpenProblems,
  createHealthcheckTriageSource,
  HEALTHCHECK_TRIAGE_SOURCE_ID,
  deriveHealthcheckTriageDrafts,
  problemKeyOf,
} from "./issue-source";
import { failingSinceKey, type FailingSinceReader } from "./failing-since";

/** A reader that knows no streak (the source still requires one). */
const noStreaks: FailingSinceReader = { readFailingSince: async () => new Map() };

type Check = HealthcheckSignalStatuses[string]["checkStatuses"][number];
type Slice = Check["slices"][number];

const slice = (
  environmentId: string | null,
  status: Slice["status"],
  sourceId: string | null = null,
  sourceLabel?: string,
): Slice => ({
  environmentId,
  sourceId,
  sourceLabel,
  status,
  runsConsidered: 3,
});

const check = (overrides: Partial<Check>): Check => ({
  configurationId: "c1",
  configurationName: "Ping",
  status: "unhealthy",
  runsConsidered: 5,
  sliceCount: 1,
  failingSliceCount: 1,
  slices: [],
  ...overrides,
});

const statusOf = (
  checkStatuses: Check[],
  status: HealthcheckSignalStatuses[string]["status"] = "unhealthy",
): HealthcheckSignalStatuses[string] => ({
  status,
  evaluatedAt: new Date(),
  checkStatuses,
});

describe("deriveHealthcheckTriageDrafts", () => {
  it("reports one issue per failing check (not one per system)", () => {
    const drafts = deriveHealthcheckTriageDrafts({
      statuses: {
        s1: statusOf([
          check({ configurationId: "c1", configurationName: "Ping" }),
          check({
            configurationId: "c2",
            configurationName: "HTTP",
            status: "degraded",
          }),
          check({ configurationId: "c3", status: "healthy" }),
        ]),
      },
    });
    expect(drafts.map((d) => [d.dedupeKey, d.severity, d.title])).toEqual([
      ["c1:", "error", "Ping"],
      ["c2:", "warn", "HTTP"],
    ]);
    expect(drafts[0]).toMatchObject({
      systemId: "s1",
      kind: "healthcheck.check",
      href: "/health-checks/c1/systems/s1",
      // The access gate decides on the check the issue names.
      gateResourceId: "c1",
      accessRule: "healthcheck.healthcheck.manage",
    });
  });

  it("splits a fanned-out check per failing environment", () => {
    const drafts = deriveHealthcheckTriageDrafts({
      statuses: {
        s1: statusOf([
          check({
            slices: [
              slice("prod", "unhealthy"),
              slice("staging", "degraded"),
              slice("dev", "healthy"),
            ],
          }),
        ]),
      },
    });
    expect(
      drafts.map((d) => [d.dedupeKey, d.environmentId, d.severity]),
    ).toEqual([
      ["c1:prod", "prod", "error"],
      ["c1:staging", "staging", "warn"],
    ]);
  });

  it("collapses failing locations of one environment into one issue", () => {
    const [draft] = deriveHealthcheckTriageDrafts({
      statuses: {
        s1: statusOf([
          check({
            slices: [
              slice("prod", "healthy", null),
              slice("prod", "unhealthy", "sat-1", "Frankfurt"),
            ],
          }),
        ]),
      },
    });
    expect(draft.detail).toBe("Down from Frankfurt (1 of 2 locations)");
  });

  it("does not report an incident-only override", () => {
    expect(
      deriveHealthcheckTriageDrafts({
        statuses: {
          s1: {
            ...statusOf([check({ status: "healthy" })]),
            override: { status: "unhealthy", source: "incident", reason: "x" },
          },
        },
      }),
    ).toEqual([]);
  });
});

describe("createHealthcheckTriageSource", () => {
  it("reads candidates through the cache and forwards change notifications", async () => {
    const readBulk = mock(async (ids: string[]) => {
      const out: HealthcheckSignalStatuses = {};
      for (const id of ids) out[id] = statusOf([check({})]);
      return out;
    });
    const notifier = createTriageChangeNotifier();
    const source = createHealthcheckTriageSource({
      candidateSource: { getUnhealthyCandidateSystemIds: async () => ["s1"] },
      cache: { readBulk },
      sinceReader: noStreaks,
      notifier,
    });
    expect(source.id).toBe(HEALTHCHECK_TRIAGE_SOURCE_ID);
    expect((await source.readAll()).map((d) => d.systemId)).toEqual(["s1"]);
    expect(readBulk).toHaveBeenCalledWith(["s1"]);

    const listener = mock(() => {});
    source.subscribe?.(listener);
    notifier.notify();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("gates a caller without the status rule on READ access to the system", () => {
    const source = createHealthcheckTriageSource({
      candidateSource: { getUnhealthyCandidateSystemIds: async () => [] },
      cache: { readBulk: async () => ({}) },
      sinceReader: noStreaks,
    });
    expect(source.resourceType).toBe("healthcheck.healthcheck");
  });

  it("skips the cache read when no system has checks", async () => {
    const readBulk = mock(async () => ({}));
    const source = createHealthcheckTriageSource({
      candidateSource: { getUnhealthyCandidateSystemIds: async () => [] },
      cache: { readBulk },
      sinceReader: noStreaks,
    });
    expect(await source.readAll()).toEqual([]);
    expect(readBulk).not.toHaveBeenCalled();
  });
});

describe("a failing check always carries `since`", () => {
  const failing = {
    candidateSource: { getUnhealthyCandidateSystemIds: async () => ["s1"] },
    cache: { readBulk: async () => ({ s1: statusOf([check({})]) }) },
  };

  it("takes the start of the failing streak from the reader", async () => {
    const readFailingSince = mock(async () =>
      new Map([
        [
          failingSinceKey({ systemId: "s1", configurationId: "c1", environmentId: null }),
          "2026-06-01T08:00:00.000Z",
        ],
      ]),
    );
    const source = createHealthcheckTriageSource({
      ...failing,
      sinceReader: { readFailingSince },
    });
    const [draft] = await source.readAll();
    expect(draft.since).toBe("2026-06-01T08:00:00.000Z");
    expect(readFailingSince).toHaveBeenCalledTimes(1);
  });

  it("falls back to the open problem's start when no streak is known", async () => {
    const source = createHealthcheckTriageSource({
      ...failing,
      sinceReader: noStreaks,
      problems: () => ({
        findActiveMany: async () =>
          new Map([
            ["only", { href: "/problems/p1", openedAt: new Date("2026-06-01T07:00:00Z") }],
          ]),
        dedupeKeyOf: () => "only",
      }) as never,
    });
    const [draft] = await source.readAll();
    expect(draft.since).toBe("2026-06-01T07:00:00.000Z");
  });

  it("a failing reader never fails the read", async () => {
    const source = createHealthcheckTriageSource({
      ...failing,
      sinceReader: {
        readFailingSince: async () => {
          throw new Error("db down");
        },
      },
    });
    expect(await source.readAll()).toHaveLength(1);
  });
});

describe("a failing check links to its open problem", () => {
  const base = deriveHealthcheckTriageDrafts({
    statuses: {
      s1: statusOf([check({}), check({ configurationId: "c2", configurationName: "HTTP" })]),
    },
  });

  it("derives the problem key of a draft as the reporter does", () => {
    expect(problemKeyOf({ draft: base[0] })).toEqual({
      configurationId: "c1",
      systemId: "s1",
      environmentId: null,
    });
  });

  it("links the drafts that have a problem, gated on the problem kind's rule, and leaves the others", () => {
    const [linked, plain] = applyOpenProblems({
      drafts: base,
      problems: new Map([
        ["a", { href: "/problems/p1", openedAt: new Date("2026-06-01T07:00:00Z") }],
      ]),
      dedupeKeyOf: ({ draft }) => (draft === base[0] ? "a" : "b"),
    });
    expect(linked).toMatchObject({
      href: "/problems/p1",
      problemHref: "/problems/p1",
      accessRule: "healthcheck.healthcheck.status.read",
    });
    expect(plain).toEqual(base[1]);
    expect(plain.problemHref).toBeUndefined();
  });

  it("looks every failing check up in ONE batched call", async () => {
    const findActiveMany = mock(async () => new Map());
    const source = createHealthcheckTriageSource({
      candidateSource: { getUnhealthyCandidateSystemIds: async () => ["s1"] },
      cache: {
        readBulk: async () => ({
          s1: statusOf([check({}), check({ configurationId: "c2" })]),
        }),
      },
      sinceReader: noStreaks,
      problems: () => ({ findActiveMany, dedupeKeyOf: () => "k" }) as never,
    });
    await source.readAll();
    expect(findActiveMany).toHaveBeenCalledTimes(1);
  });
});
