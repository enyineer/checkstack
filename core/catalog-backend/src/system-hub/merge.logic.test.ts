import { describe, expect, it } from "bun:test";
import type {
  SystemActivityItem,
  SystemFailingItem,
} from "@checkstack/catalog-common";
import {
  applyStatusSource,
  buildCoverage,
  foldSystemWideStatus,
  mergeActivity,
  mergeDownstream,
  mergeSituation,
  runSource,
  type SourceOutcome,
} from "./merge.logic";
import type { SystemSituationPart } from "@checkstack/catalog-backend-api";

const t = (iso: string) => new Date(iso);

function failing(
  overrides: Partial<SystemFailingItem> & Pick<SystemFailingItem, "id">,
): SystemFailingItem {
  return {
    sourceId: "healthcheck",
    kind: "check",
    name: overrides.id,
    status: "down",
    since: null,
    locations: null,
    lastResult: null,
    lastResultAt: null,
    href: null,
    ...overrides,
  };
}

function ok(
  sourceId: string,
  value: SystemSituationPart,
): SourceOutcome<SystemSituationPart> {
  return { sourceId, label: sourceId, outcome: "ok", value };
}

const base = {
  systemId: "sys-1",
  evaluatedAt: t("2026-12-07T12:00:00Z"),
  environmentNames: new Map([
    ["env-prod", "production"],
    ["env-stg", "staging"],
  ]),
  reachSourceIds: new Set(["dependency", "status-page"]),
};

describe("mergeSituation", () => {
  it("collects open contributed sections, qualified by the contributing plugin", () => {
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("cost", {
          sections: [
            {
              id: "spend",
              title: "Monthly spend",
              items: [{ id: "i1", label: "Compute", detail: "$120" }],
              hiddenCount: 2,
            },
          ],
        }),
        ok("other.feed", { sections: [{ id: "x", title: "Other", items: [] }] }),
      ],
    });
    expect(merged.sections).toEqual([
      {
        id: "cost.spend",
        sourceId: "cost",
        title: "Monthly spend",
        items: [{ id: "i1", label: "Compute", detail: "$120" }],
        hiddenCount: 2,
      },
      { id: "other.x", sourceId: "other.feed", title: "Other", items: [] },
    ]);
  });

  it("no status slice at all reads as nodata, never as up", () => {
    const merged = mergeSituation({ ...base, parts: [] });
    expect(merged.status).toBe("nodata");
    expect(merged.since).toBeNull();
    expect(merged.coverage.checkedSources).toEqual([]);
  });

  it("worst status wins and since comes from the slice that set it", () => {
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("a", {
          status: {
            status: "degraded",
            since: t("2026-12-07T10:00:00Z"),
            sinceEnvironmentId: "env-stg",
            environments: [{ environmentId: "env-stg", status: "degraded" }],
          },
        }),
        ok("b", {
          status: {
            status: "down",
            since: t("2026-12-07T11:30:00Z"),
            sinceEnvironmentId: "env-prod",
            environments: [
              { environmentId: "env-prod", status: "down" },
              { environmentId: "env-stg", status: "up" },
            ],
          },
        }),
      ],
    });
    expect(merged.status).toBe("down");
    expect(merged.since).toEqual(t("2026-12-07T11:30:00Z"));
    expect(merged.sinceEnvironmentId).toBe("env-prod");
    expect(merged.environments).toEqual([
      { environmentId: "env-prod", name: "production", status: "down" },
      { environmentId: "env-stg", name: "staging", status: "degraded" },
    ]);
  });

  it("maintenance ranks below degraded and nodata (worstStatus rank, M15)", () => {
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("a", {
          status: {
            status: "maintenance",
            since: null,
            sinceEnvironmentId: null,
            environments: [],
          },
        }),
        ok("b", {
          status: {
            status: "degraded",
            since: null,
            sinceEnvironmentId: null,
            environments: [],
          },
        }),
      ],
    });
    expect(merged.status).toBe("degraded");
  });

  it("among equally-worst slices the earliest known since wins", () => {
    const slice = (since: Date | null) => ({
      status: "down" as const,
      since,
      sinceEnvironmentId: null,
      environments: [],
    });
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("a", { status: slice(null) }),
        ok("b", { status: slice(t("2026-12-07T11:00:00Z")) }),
        ok("c", { status: slice(t("2026-12-07T09:00:00Z")) }),
      ],
    });
    expect(merged.since).toEqual(t("2026-12-07T09:00:00Z"));
  });

  it("orders failing items worst first, then longest failing, then name", () => {
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("healthcheck", {
          failing: [
            failing({ id: "b", status: "degraded", since: t("2026-12-07T08:00:00Z") }),
            failing({ id: "c", status: "down", since: null }),
            failing({ id: "a", status: "down", since: t("2026-12-07T10:00:00Z") }),
          ],
        }),
        ok("slo", {
          failing: [failing({ id: "d", sourceId: "slo", kind: "slo", status: "down", since: t("2026-12-07T09:00:00Z") })],
        }),
      ],
    });
    expect(merged.failing.map((f) => f.id)).toEqual(["d", "a", "c", "b"]);
  });

  it("orders incidents status-forcing first, then most recently updated; maintenances by start", () => {
    const incident = (id: string, forcesStatus: boolean, lastUpdateAt: Date) => ({
      id,
      reference: `INC-${id}`,
      title: id,
      status: "investigating",
      severity: "major",
      forcesStatus,
      lastUpdateAt,
      href: `/incidents/${id}`,
    });
    const maintenance = (id: string, startsAt: Date) => ({
      id,
      title: id,
      status: "scheduled",
      startsAt,
      endsAt: null,
      href: `/maintenance/${id}`,
    });
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("incident", {
          incidents: [
            incident("1", false, t("2026-12-07T11:00:00Z")),
            incident("2", true, t("2026-12-07T09:00:00Z")),
            incident("3", false, t("2026-12-07T11:30:00Z")),
          ],
        }),
        ok("maintenance", {
          maintenances: [
            maintenance("m2", t("2026-12-08T10:00:00Z")),
            maintenance("m1", t("2026-12-07T10:00:00Z")),
          ],
        }),
      ],
    });
    expect(merged.response.incidents.map((i) => i.id)).toEqual(["2", "3", "1"]);
    expect(merged.response.maintenances.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("reports unreadable and failed sources in coverage, never as clear", () => {
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("healthcheck", {}),
        { sourceId: "incident", label: "incident", outcome: "inaccessible" },
        { sourceId: "slo", label: "slo", outcome: "failed", error: "timed out" },
      ],
      statusPages: { sourceId: "status-page", label: "status-page", outcome: "inaccessible" },
    });
    expect(merged.coverage).toEqual({
      checkedSources: ["healthcheck"],
      inaccessibleSources: ["incident", "status-page"],
      failedSources: ["slo"],
      sourceLabels: {
        healthcheck: "healthcheck",
        incident: "incident",
        slo: "slo",
        "status-page": "status-page",
      },
    });
    expect(merged.reach.statusPageComponents).toEqual([]);
    expect(merged.reach.failedSources).toEqual([]);
  });

  it("names the failed sources that feed the reach", () => {
    const merged = mergeSituation({
      ...base,
      parts: ["dependency", "slo"].map((sourceId) => ({
        sourceId,
        label: sourceId,
        outcome: "failed" as const,
        error: "timed out",
      })),
    });
    expect(merged.reach.failedSources).toEqual(["dependency"]);
    expect(merged.coverage.failedSources).toEqual(["dependency", "slo"]);
  });

  it("carries status page components sorted by page then label", () => {
    const merged = mergeSituation({
      ...base,
      parts: [],
      statusPages: {
        sourceId: "status-page",
        label: "status-page",
        outcome: "ok",
        value: [
          { statusPageId: "p2", statusPageName: "Public", label: "API", published: true },
          { statusPageId: "p1", statusPageName: "Internal", label: "Checkout", published: false },
        ],
      },
    });
    expect(merged.reach.statusPageComponents.map((c) => c.statusPageId)).toEqual([
      "p1",
      "p2",
    ]);
    expect(merged.coverage.checkedSources).toEqual(["status-page"]);
  });

  it("lists a page once per label when it shows the system in several widgets", () => {
    const component = { statusPageId: "p1", statusPageName: "Public", label: "API", published: true };
    const merged = mergeSituation({
      ...base,
      parts: [],
      statusPages: {
        sourceId: "status-page",
        label: "status-page",
        outcome: "ok",
        value: [component, component, component, { ...component, label: "Checkout" }],
      },
    });
    expect(merged.reach.statusPageComponents.map((c) => c.label)).toEqual(["API", "Checkout"]);
  });
});

describe("mergeDownstream", () => {
  it("dedupes by system (shallowest wins), sums hidden counts, worst first", () => {
    const item = (systemId: string, status: "up" | "down", depth: number) => ({
      systemId,
      name: systemId,
      status,
      since: null,
      depth,
    });
    const merged = mergeDownstream([
      { items: [item("x", "up", 2), item("y", "up", 1)], hiddenCount: 2 },
      { items: [item("x", "up", 1), item("z", "down", 3)], hiddenCount: 1 },
    ]);
    expect(merged.hiddenCount).toBe(3);
    expect(merged.items.map((i) => [i.systemId, i.depth])).toEqual([
      ["z", 3],
      ["x", 1],
      ["y", 1],
    ]);
  });
});

describe("mergeActivity", () => {
  const entry = (id: string, at: string): SystemActivityItem => ({
    id,
    sourceId: id.split(":")[0],
    kind: "status",
    at: t(at),
    title: id,
    status: null,
    actor: null,
    href: null,
  });

  it("sorts newest first, applies before + limit, dedupes, keeps coverage", () => {
    const page = mergeActivity({
      outcomes: [
        {
          sourceId: "healthcheck",
          label: "healthcheck",
          outcome: "ok",
          value: [
            entry("healthcheck:1", "2026-12-07T10:00:00Z"),
            entry("healthcheck:2", "2026-12-07T12:00:00Z"),
            entry("healthcheck:1", "2026-12-07T10:00:00Z"),
          ],
        },
        {
          sourceId: "incident",
          label: "incident",
          outcome: "ok",
          value: [
            entry("incident:a", "2026-12-07T11:00:00Z"),
            entry("incident:b", "2026-12-07T09:00:00Z"),
          ],
        },
        { sourceId: "automation", label: "automation", outcome: "inaccessible" },
      ],
      limit: 2,
      before: t("2026-12-07T12:00:00Z"),
    });
    expect(page.items.map((i) => i.id)).toEqual(["incident:a", "healthcheck:1"]);
    expect(page.coverage.inaccessibleSources).toEqual(["automation"]);
  });

  it("breaks timestamp ties by id so paging is stable", () => {
    const page = mergeActivity({
      outcomes: [
        {
          sourceId: "x",
          label: "x",
          outcome: "ok",
          value: [entry("x:b", "2026-12-07T10:00:00Z"), entry("x:a", "2026-12-07T10:00:00Z")],
        },
      ],
      limit: 10,
      before: t("2026-12-08T00:00:00Z"),
    });
    expect(page.items.map((i) => i.id)).toEqual(["x:a", "x:b"]);
  });
});

describe("runSource", () => {
  it("maps a reply, an unreadable reply, a throw, an access error and a timeout", async () => {
    expect(
      await runSource({
        sourceId: "s", label: "things",
        read: async () => ({ accessible: true, value: 1 }),
      }),
    ).toEqual({ sourceId: "s", label: "things", outcome: "ok", value: 1 });
    expect(
      await runSource({ sourceId: "s", label: "things", read: async () => ({ accessible: false }) }),
    ).toEqual({ sourceId: "s", label: "things", outcome: "inaccessible" });
    expect(
      await runSource({
        sourceId: "s", label: "things",
        read: async () => {
          throw new Error("boom");
        },
      }),
    ).toEqual({ sourceId: "s", label: "things", outcome: "failed", error: "boom" });
    expect(
      await runSource({
        sourceId: "s", label: "things",
        read: async () => {
          throw Object.assign(new Error("nope"), { code: "FORBIDDEN" });
        },
      }),
    ).toEqual({ sourceId: "s", label: "things", outcome: "inaccessible" });
    const slow = await runSource({
      sourceId: "s", label: "things",
      timeoutMs: 5,
      read: () => new Promise(() => {}),
    });
    expect(slow.outcome).toBe("failed");
  });
});

describe("buildCoverage", () => {
  it("dedupes and sorts every list", () => {
    expect(
      buildCoverage([
        { sourceId: "b", label: "b", outcome: "ok", value: 1 },
        { sourceId: "a", label: "a", outcome: "ok", value: 1 },
        { sourceId: "a", label: "a", outcome: "ok", value: 2 },
      ]),
    ).toEqual({
      checkedSources: ["a", "b"],
      inaccessibleSources: [],
      failedSources: [],
      sourceLabels: { a: "a", b: "b" },
    });
  });
});

describe("applyStatusSource", () => {
  const hc = ok("healthcheck", {
    status: {
      status: "degraded",
      since: t("2026-12-07T10:00:00Z"),
      sinceEnvironmentId: "env-a",
      environments: [{ environmentId: "env-a", status: "degraded" }],
    },
    failing: [failing({ id: "c1" })],
  });
  const triage = (
    value: Parameters<typeof applyStatusSource>[0]["statusOutcome"],
  ) => value;

  it("keeps the contributors when the source did not answer or has no opinion", () => {
    for (const outcome of [
      triage({ sourceId: "triage", label: "triage", outcome: "inaccessible" }),
      triage({ sourceId: "triage", label: "triage", outcome: "failed", error: "x" }),
      triage({ sourceId: "triage", label: "triage", outcome: "ok", value: null }),
      undefined,
    ]) {
      expect(
        applyStatusSource({ contributed: [hc], statusOutcome: outcome }),
      ).toEqual([hc]);
    }
  });

  it("replaces the status slice but keeps environments, failing items and a same-status since", () => {
    const merged = applyStatusSource({
      contributed: [hc],
      statusOutcome: triage({
        sourceId: "triage",
        label: "triage",
        outcome: "ok",
        value: {
          status: "degraded",
          since: null,
          sinceEnvironmentId: null,
          environments: [],
        },
      }),
    });
    const situation = mergeSituation({
      reachSourceIds: new Set<string>(),
      systemId: "s",
      evaluatedAt: t("2026-12-07T12:00:00Z"),
      parts: merged,
      environmentNames: new Map([["env-a", "A"]]),
    });
    expect(situation.status).toBe("degraded");
    expect(situation.since).toEqual(t("2026-12-07T10:00:00Z"));
    expect(situation.environments).toEqual([
      { environmentId: "env-a", name: "A", status: "degraded" },
    ]);
    expect(situation.failing).toHaveLength(1);
    expect(situation.coverage.checkedSources).toEqual(["healthcheck", "triage"]);
  });

  it("lets triage win over a better contributor status", () => {
    const merged = applyStatusSource({
      contributed: [hc],
      statusOutcome: triage({
        sourceId: "triage",
        label: "triage",
        outcome: "ok",
        value: {
          status: "down",
          since: t("2026-12-07T11:00:00Z"),
          sinceEnvironmentId: null,
          environments: [],
        },
      }),
    });
    const situation = mergeSituation({
      reachSourceIds: new Set<string>(),
      systemId: "s",
      evaluatedAt: t("2026-12-07T12:00:00Z"),
      parts: merged,
      environmentNames: new Map(),
    });
    expect(situation.status).toBe("down");
    expect(situation.since).toEqual(t("2026-12-07T11:00:00Z"));
  });

  it("never reads better than the measured check health (one status model)", () => {
    // Regression (UX critic H5): a Major incident (degraded) on a system whose
    // checks are down showed Degraded here while the Systems list said Down.
    const down = ok("healthcheck", {
      status: {
        status: "down",
        since: t("2026-12-07T09:00:00Z"),
        sinceEnvironmentId: null,
        environments: [],
      },
    });
    const merged = applyStatusSource({
      contributed: [down],
      statusOutcome: triage({
        sourceId: "triage",
        label: "triage",
        outcome: "ok",
        value: {
          status: "degraded",
          since: t("2026-12-07T11:00:00Z"),
          sinceEnvironmentId: null,
          environments: [],
        },
      }),
    });
    const situation = mergeSituation({
      reachSourceIds: new Set<string>(),
      systemId: "s",
      evaluatedAt: t("2026-12-07T12:00:00Z"),
      parts: merged,
      environmentNames: new Map(),
    });
    expect(situation.status).toBe("down");
    expect(situation.since).toEqual(t("2026-12-07T09:00:00Z"));
  });
});

describe("foldSystemWideStatus", () => {
  const envs = [
    { environmentId: "e1", name: "production", status: "up" as const },
    { environmentId: "e2", name: "staging", status: "up" as const },
  ];

  it("raises every environment to a system-wide status no environment explains", () => {
    const folded = foldSystemWideStatus({ status: "down", environments: envs });
    expect(folded.map((e) => e.status)).toEqual(["down", "down"]);
  });

  it("leaves environments alone when one of them explains the status", () => {
    const explained = [{ ...envs[0]!, status: "down" as const }, envs[1]!];
    const folded = foldSystemWideStatus({ status: "down", environments: explained });
    expect(folded.map((e) => e.status)).toEqual(["down", "up"]);
  });

  it("does not raise for up, no data or paused", () => {
    for (const status of ["up", "nodata", "paused"] as const) {
      expect(
        foldSystemWideStatus({ status, environments: envs }).map((e) => e.status),
      ).toEqual(["up", "up"]);
    }
  });

  it("keeps a worse environment worse than a milder system-wide status", () => {
    const mixed = [{ ...envs[0]!, status: "degraded" as const }, envs[1]!];
    const folded = foldSystemWideStatus({ status: "maintenance", environments: mixed });
    expect(folded.map((e) => e.status)).toEqual(["degraded", "up"]);
  });
});

describe("mergeSituation environments agree with the system status", () => {
  it("an incident forcing Down puts every environment at Down while checks are healthy", () => {
    const merged = mergeSituation({
      ...base,
      parts: [
        ok("healthcheck", {
          status: {
            status: "up",
            since: null,
            sinceEnvironmentId: null,
            environments: [
              { environmentId: "env-prod", status: "up" },
              { environmentId: "env-stg", status: "up" },
            ],
          },
        }),
        ok("incident", {
          status: {
            status: "down",
            since: t("2026-12-07T11:00:00Z"),
            sinceEnvironmentId: null,
            environments: [],
          },
        }),
      ],
    });
    expect(merged.status).toBe("down");
    expect(merged.environments.map((e) => e.status)).toEqual(["down", "down"]);
  });
});
