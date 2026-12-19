import { describe, expect, mock, test } from "bun:test";
import {
  createAnomalyTriageSource,
  deriveAnomalyTriageDrafts,
  deriveEarlySignalDrafts,
  earlySignalsHref,
  findProblemHrefs,
  foldAnomalyRows,
  problemKeyOf,
  type AnomalyProblemFinder,
} from "./triage-source";
import type { ActiveTriageAnomalyRow } from "./service";

const RESPONSE_TIME = "collectors.healthcheck-http.request.responseTimeMs";
const SUCCESS_RATE = "collectors.healthcheck-http.request.successRate";
const RATIO = "collectors.metricstream.metric-window.ratio";

const row = (overrides: Partial<ActiveTriageAnomalyRow>): ActiveTriageAnomalyRow => ({
  systemId: "sys-1",
  configurationId: "cfg-1",
  environmentId: null,
  fieldPath: RESPONSE_TIME,
  kind: "spike",
  state: "anomaly",
  observedValue: "412",
  baselineValue: 300,
  startedAt: "2026-06-01T10:00:00.000Z",
  ...overrides,
});

const problem = (href: string, openedAt: string) => ({
  href,
  openedAt: new Date(openedAt),
});

describe("foldAnomalyRows", () => {
  test("one group per system, check and environment; only confirmed rows", () => {
    const groups = foldAnomalyRows({
      rows: [
        row({}),
        row({ fieldPath: SUCCESS_RATE }),
        row({ environmentId: "prod" }),
        row({ configurationId: "cfg-2" }),
        row({ fieldPath: RATIO, state: "suspicious" }),
      ],
    });
    expect(groups.map((g) => [g.configurationId, g.environmentId, g.rows.length])).toEqual([
      ["cfg-1", null, 2],
      ["cfg-1", "prod", 1],
      ["cfg-2", null, 1],
    ]);
  });
});

describe("deriveAnomalyTriageDrafts", () => {
  test("a single metric reads as a human phrase with observed vs normal and its unit", () => {
    const [draft] = deriveAnomalyTriageDrafts({ rows: [row({})] });
    expect(draft).toMatchObject({
      kind: "anomaly.anomaly",
      severity: "warn",
      status: "degraded",
      title: "Response time above normal",
      detail: "observed 412 ms vs normal 300 ms",
      since: "2026-06-01T10:00:00.000Z",
      dedupeKey: "cfg-1:",
      problemHref: null,
      accessRule: "anomaly.anomaly_feed.read",
    });
    expect(draft.title).not.toContain("collectors.");
  });

  test("label examples from real field paths, unknown ones included", () => {
    const titles = deriveAnomalyTriageDrafts({
      rows: [
        row({ configurationId: "a", fieldPath: SUCCESS_RATE, observedValue: "0.8", baselineValue: 0.99 }),
        row({ configurationId: "b", fieldPath: RATIO, observedValue: "x", baselineValue: null }),
        row({ configurationId: "c", fieldPath: "custom.value" }),
        row({ configurationId: "d", fieldPath: RESPONSE_TIME, kind: "drift" }),
      ],
    }).map((d) => d.title);
    expect(titles).toEqual([
      "Success rate below normal",
      "Ratio unusual",
      "custom.value above normal",
      "Response time drifting up",
    ]);
  });

  test("several metrics of one check fold into ONE issue, keyed per check and environment", () => {
    const drafts = deriveAnomalyTriageDrafts({
      rows: [
        row({ startedAt: "2026-06-01T10:00:00.000Z" }),
        row({ fieldPath: SUCCESS_RATE, observedValue: "0.8", baselineValue: 0.99, startedAt: "2026-06-01T09:00:00.000Z" }),
        row({ fieldPath: RATIO, observedValue: "1", baselineValue: null }),
        row({ environmentId: "prod" }),
      ],
    });
    expect(drafts.map((d) => [d.dedupeKey, d.title, d.environmentId])).toEqual([
      ["cfg-1:", "3 metrics unusual", null],
      ["cfg-1:prod", "Response time above normal", "prod"],
    ]);
    expect(drafts[0].detail).toBe(
      "Response time above normal, Success rate below normal, Ratio unusual",
    );
    // The earliest start of the folded fields, stable while they stay anomalous.
    expect(drafts[0].since).toBe("2026-06-01T09:00:00.000Z");
  });

  test("a long list of metrics is cut to three names", () => {
    const [draft] = deriveAnomalyTriageDrafts({
      rows: ["a", "b", "c", "d", "e"].map((name) =>
        row({ fieldPath: `collectors.x.y.${name}` }),
      ),
    });
    expect(draft.title).toBe("5 metrics unusual");
    expect(draft.detail).toBe("A above normal, B above normal, C above normal and 2 more");
  });

  test("suspicious rows are not issues", () => {
    expect(deriveAnomalyTriageDrafts({ rows: [row({ state: "suspicious" })] })).toEqual([]);
  });

  test("without a problem it links to the anomalies page of the system", () => {
    const [draft] = deriveAnomalyTriageDrafts({ rows: [row({})] });
    expect(draft.href).toBe("/anomalies?system=sys-1");
    expect(draft.problemHref).toBeNull();
  });

  test("with an open problem it links to the problem page", () => {
    const [draft] = deriveAnomalyTriageDrafts({
      rows: [row({})],
      problemHrefs: new Map([["sys-1|cfg-1|", "/problems/p1"]]),
    });
    expect(draft.href).toBe("/problems/p1");
    expect(draft.problemHref).toBe("/problems/p1");
  });
});

describe("findProblemHrefs", () => {
  const rows = [
    row({}),
    row({ fieldPath: SUCCESS_RATE }),
    row({ environmentId: "prod", kind: "drift" }),
  ];

  test("looks every folded field up in ONE batched call, with the stored problem key", async () => {
    const dedupeKeyOf = ({ key }: { key: unknown }) => JSON.stringify(key);
    const [r0, r1] = rows.map((r) => dedupeKeyOf({ key: problemKeyOf({ row: r }) }));
    const findActiveMany = mock(
      async (_keys: unknown[]) =>
        new Map([
          [r0!, problem("/problems/new", "2026-06-02T00:00:00Z")],
          [r1!, problem("/problems/old", "2026-06-01T00:00:00Z")],
        ]),
    );
    const hrefs = await findProblemHrefs({
      finder: { findActiveMany, dedupeKeyOf } as unknown as AnomalyProblemFinder,
      groups: foldAnomalyRows({ rows }),
    });
    expect(findActiveMany).toHaveBeenCalledTimes(1);
    expect(findActiveMany.mock.calls[0]![0]).toEqual(rows.map((r) => problemKeyOf({ row: r })));
    expect(problemKeyOf({ row: rows[2]! })).toEqual({
      systemId: "sys-1",
      environmentId: "prod",
      configurationId: "cfg-1",
      fieldPath: RESPONSE_TIME,
      anomalyKind: "drift",
    });
    // The group links to its OLDEST open problem; the group without one has no link.
    expect([...hrefs]).toEqual([["sys-1|cfg-1|", "/problems/old"]]);
  });

  test("no finder, nothing to look up, or a failing lookup means no link and no throw", async () => {
    expect((await findProblemHrefs({ finder: undefined, groups: foldAnomalyRows({ rows }) })).size).toBe(0);
    const never = mock(async () => []);
    await findProblemHrefs({
      finder: { findActiveMany: never } as unknown as AnomalyProblemFinder,
      groups: [],
    });
    expect(never).not.toHaveBeenCalled();
    const failing = {
      findActiveMany: async () => {
        throw new Error("db down");
      },
    } as unknown as AnomalyProblemFinder;
    expect((await findProblemHrefs({ finder: failing, groups: foldAnomalyRows({ rows }) })).size).toBe(0);
  });
});

describe("early signals", () => {
  test("only suspicious rows count, one draft per system, check and environment", () => {
    const drafts = deriveEarlySignalDrafts({
      rows: [
        row({ state: "suspicious" }),
        row({ state: "suspicious", fieldPath: SUCCESS_RATE }),
        row({ state: "suspicious", systemId: "sys-2" }),
        row({ state: "anomaly" }),
      ],
    });
    expect(drafts.map((d) => [d.systemId, d.dedupeKey, d.severity])).toEqual([
      ["sys-1", "cfg-1:", "info"],
      ["sys-2", "cfg-1:", "info"],
    ]);
  });

  test("the review link opens the open anomalies, on the system when there is exactly one", () => {
    expect(earlySignalsHref({ systemIds: [] })).toBeNull();
    expect(earlySignalsHref({ systemIds: ["sys-1"] })).toBe("/anomalies?view=early&system=sys-1");
    expect(earlySignalsHref({ systemIds: ["sys-1", "sys-2"] })).toBe("/anomalies?view=early");
  });
});

describe("createAnomalyTriageSource", () => {
  const rows = [row({}), row({ state: "suspicious", systemId: "sys-2" })];
  const service = {
    getActiveTriageAnomalies: mock(async ({ states }: { states: readonly string[] }) =>
      rows.filter((r) => states.includes(r.state)),
    ),
  };

  test("issues are the confirmed anomalies, linked to their problem", async () => {
    const findActiveMany = mock(
      async () => new Map([["k", problem("/problems/p1", "2026-06-01T00:00:00Z")]]),
    );
    const source = createAnomalyTriageSource({
      service,
      problems: { findActiveMany, dedupeKeyOf: () => "k" } as unknown as AnomalyProblemFinder,
    });
    expect(source.sourceId).toBe("anomaly.issues");
    const drafts = await source.readAll();
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ systemId: "sys-1", problemHref: "/problems/p1" });
    expect(findActiveMany).toHaveBeenCalledTimes(1);
  });

  test("early signals are read separately and never appear as issues", async () => {
    const source = createAnomalyTriageSource({ service });
    expect((await source.readAll()).map((d) => d.systemId)).toEqual(["sys-1"]);
    const early = await source.earlySignals!.readAll();
    expect(early.map((d) => d.systemId)).toEqual(["sys-2"]);
    expect(source.earlySignals!.href({ systemIds: ["sys-2"] })).toBe(
      "/anomalies?view=early&system=sys-2",
    );
  });

  test("a caller without the feed rule is gated on READ access to the system (anomalies have no grants of their own)", () => {
    const source = createAnomalyTriageSource({ service });
    expect(source.resourceType).toBe("catalog.system");
  });
});
