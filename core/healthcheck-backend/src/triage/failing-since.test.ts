import { describe, expect, it, mock } from "bun:test";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import {
  applyFailingSince,
  failingSinceKey,
  parseCheckDedupeKey,
} from "./failing-since";
import { createHealthcheckTriageSource } from "./issue-source";
import type { HealthcheckSignalStatuses } from "@checkstack/healthcheck-common";

const draft = (over: Partial<TriageIssueDraft>): TriageIssueDraft => ({
  systemId: "s1",
  dedupeKey: "c1:prod",
  severity: "error",
  title: "Ping",
  since: null,
  ...over,
});

const key = (environmentId: string | null, configurationId = "c1", systemId = "s1") =>
  failingSinceKey({ systemId, configurationId, environmentId });

describe("parseCheckDedupeKey", () => {
  it("splits the check and environment, env-less is null", () => {
    expect(parseCheckDedupeKey({ dedupeKey: "c1:prod" })).toEqual({
      configurationId: "c1",
      environmentId: "prod",
    });
    expect(parseCheckDedupeKey({ dedupeKey: "c1:" })).toEqual({
      configurationId: "c1",
      environmentId: null,
    });
  });
});

describe("applyFailingSince", () => {
  it("fills each draft from the exact (system, check, environment) streak", () => {
    const result = applyFailingSince({
      drafts: [
        draft({ dedupeKey: "c1:prod" }),
        draft({ dedupeKey: "c1:stage" }),
      ],
      since: new Map([
        [key("prod"), "2026-06-01T10:00:00.000Z"],
        [key("stage"), "2026-06-02T10:00:00.000Z"],
      ]),
    });
    expect(result.map((d) => d.since)).toEqual([
      "2026-06-01T10:00:00.000Z",
      "2026-06-02T10:00:00.000Z",
    ]);
  });

  it("an env-less fallback draft takes the earliest streak of any environment", () => {
    const [result] = applyFailingSince({
      drafts: [draft({ dedupeKey: "c1:" })],
      since: new Map([
        [key("prod"), "2026-06-03T10:00:00.000Z"],
        [key("stage"), "2026-06-01T10:00:00.000Z"],
        [key("prod", "other-check"), "2026-01-01T00:00:00.000Z"],
      ]),
    });
    expect(result.since).toBe("2026-06-01T10:00:00.000Z");
  });

  it("keeps since null when no streak is known, and never borrows another system's", () => {
    const result = applyFailingSince({
      drafts: [draft({ dedupeKey: "c1:prod" }), draft({ dedupeKey: "c1:" })],
      since: new Map([[key("prod", "c1", "other-system"), "2026-06-01T10:00:00.000Z"]]),
    });
    expect(result.map((d) => d.since)).toEqual([null, null]);
  });
});

describe("healthcheck triage source since", () => {
  const statuses: HealthcheckSignalStatuses = {
    s1: {
      status: "unhealthy",
      evaluatedAt: new Date(),
      checkStatuses: [
        {
          configurationId: "c1",
          configurationName: "Ping",
          status: "unhealthy",
          runsConsidered: 5,
          sliceCount: 1,
          failingSliceCount: 1,
          slices: [
            {
              environmentId: "prod",
              sourceId: null,
              status: "unhealthy",
              runsConsidered: 3,
            },
          ],
        },
      ],
    },
  };
  const base = {
    candidateSource: { getUnhealthyCandidateSystemIds: async () => ["s1"] },
    cache: { readBulk: async () => statuses },
  };

  it("reads every failing check's streak in ONE bulk call", async () => {
    const readFailingSince = mock(async () => new Map([[key("prod"), "2026-06-01T10:00:00.000Z"]]));
    const source = createHealthcheckTriageSource({
      ...base,
      sinceReader: { readFailingSince },
      now: () => new Date("2026-06-05T00:00:00Z"),
    });
    const drafts = await source.readAll();
    expect(drafts.map((d) => d.since)).toEqual(["2026-06-01T10:00:00.000Z"]);
    expect(readFailingSince).toHaveBeenCalledTimes(1);
    expect(readFailingSince).toHaveBeenCalledWith({
      systemIds: ["s1"],
      configurationIds: ["c1"],
      now: new Date("2026-06-05T00:00:00Z"),
    });
  });

  it("never fails the issue read when the since lookup fails", async () => {
    const source = createHealthcheckTriageSource({
      ...base,
      sinceReader: {
        readFailingSince: async () => {
          throw new Error("slow query cancelled");
        },
      },
    });
    const drafts = await source.readAll();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].since).toBeNull();
  });
});
