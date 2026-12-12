import { describe, it, expect, mock } from "bun:test";
import {
  HEALTHCHECK_SIGNAL_SOURCE_ID,
  type HealthcheckSignalStatuses,
} from "@checkstack/healthcheck-common";
import { createTriageChangeNotifier } from "@checkstack/triage-backend";
import {
  createHealthcheckTriageSource,
  deriveHealthcheckTriageDrafts,
} from "./issue-source";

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
      kind: "check",
      href: "/health-checks/c1/systems/s1",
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
    expect(draft.detail).toBe("Unhealthy from Frankfurt (1 of 2 locations)");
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
      notifier,
    });
    expect(source.sourceId).toBe(HEALTHCHECK_SIGNAL_SOURCE_ID);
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
    });
    expect(source.resourceType).toBe("catalog.system");
  });

  it("skips the cache read when no system has checks", async () => {
    const readBulk = mock(async () => ({}));
    const source = createHealthcheckTriageSource({
      candidateSource: { getUnhealthyCandidateSystemIds: async () => [] },
      cache: { readBulk },
    });
    expect(await source.readAll()).toEqual([]);
    expect(readBulk).not.toHaveBeenCalled();
  });
});
