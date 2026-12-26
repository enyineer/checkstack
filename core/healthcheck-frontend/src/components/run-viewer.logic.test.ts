import { describe, expect, it } from "bun:test";
import type { CollectorDto } from "@checkstack/healthcheck-common";
import {
  buildLocationStrip,
  collectorInfosForRun,
  runFailingRules,
  runReason,
  findLastHealthyRun,
  isTransportFailure,
  ruleFilterOptions,
  runVerdict,
  viewerKindsForRun,
  type ViewerRun,
} from "./run-viewer.logic";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

const ruleFailure = (key: string, message: string, ruleId: string) => ({
  key,
  field: "statusCode",
  operator: "equals",
  value: "200",
  passed: false,
  state: "fail",
  ruleId,
  message,
});

const failingResult = ({
  key = "k1",
  message = "Status code should be 200, but was 500",
}: { key?: string; message?: string } = {}) => ({
  status: "unhealthy",
  message: `Check failed: ${message}`,
  metadata: {
    connected: true,
    collectors: {
      e1: {
        _collectorId: "healthcheck-http.request",
        statusCode: 500,
        _assertions: [
          { key: "k0", field: "ok", operator: "isTrue", passed: true, state: "pass", ruleId: "r0" },
          ruleFailure(key, message, "r1"),
        ],
        _verdict: { verdict: "unhealthy", decidedBy: ["r1"], groups: [] },
      },
    },
  },
});

const transportResult = {
  status: "unhealthy",
  message: "connect ECONNREFUSED",
  metadata: { connected: false, transport: { stage: "connect", timedOut: false, message: "ECONNREFUSED" } },
};

const run = (overrides: Partial<ViewerRun> & { id: string }): ViewerRun => ({
  status: "healthy",
  timestamp: at(0),
  ...overrides,
});

describe("verdicts", () => {
  it("tells a transport failure from a failed rule", () => {
    expect(runVerdict({ status: "unhealthy", result: transportResult })).toBe("transportFailure");
    expect(runVerdict({ status: "unhealthy", result: failingResult() })).toBe("failed");
    expect(runVerdict({ status: "degraded", result: {} })).toBe("degraded");
    expect(runVerdict({ status: "healthy", result: transportResult })).toBe("passed");
  });

  it("counts a collector transport error as a transport failure", () => {
    expect(
      isTransportFailure({
        status: "unhealthy",
        result: { metadata: { connected: true, collectors: { e1: { _collectorError: "timeout" } } } },
      }),
    ).toBe(true);
  });
});

describe("failing rules", () => {
  it("words the row in labels, never the stored message or raw keys", () => {
    expect(runFailingRules({ result: failingResult() })).toEqual([
      { key: "k1", text: "Unknown check item: Status code is 200" },
    ]);
    expect(runReason({ status: "unhealthy", result: failingResult() })).toContain("status code");
    expect(runReason({ status: "unhealthy", result: transportResult })).toBe(
      "Could not connect: connection refused",
    );
    expect(runReason({ status: "healthy", result: failingResult() })).toBeUndefined();
    // A row that came without its result (the public history) has no reason to show.
    expect(runReason({ status: "unhealthy" })).toBeUndefined();
  });

  it("reads the rules of a pre-v2 run too", () => {
    const legacy = {
      metadata: {
        collectors: {
          e1: { _assertions: [{ key: "a", field: "rowCount", operator: "equals", value: "1", passed: false }] },
        },
      },
    };
    expect(runFailingRules({ result: legacy })).toEqual([
      { key: "a", text: "Unknown check item: Row count is 1" },
    ]);
  });
});

describe("rule filter options", () => {
  const runs = [
    run({ id: "1", status: "unhealthy", result: failingResult({ key: "k1" }) }),
    run({ id: "2", status: "unhealthy", result: transportResult }),
    run({ id: "3", status: "unhealthy", result: failingResult({ key: "k2", message: "Body" }) }),
    run({ id: "4", status: "healthy", result: {} }),
  ];

  it("offers each failing rule once, most frequent first", () => {
    const options = ruleFilterOptions([...runs, run({ id: "5", status: "unhealthy", result: failingResult({ key: "k2", message: "Body" }) })]);
    expect(options.map((option) => [option.key, option.count])).toEqual([
      ["k2", 2],
      ["k1", 1],
    ]);
  });
});

describe("the server's explanation", () => {
  const explanation = {
    headline: "“Player <*> was kicked” pattern: occurrences 1, expected less than 1",
    items: [
      { entryId: "a", label: "“Player <*> joined” pattern" },
      { entryId: "b", label: "“Player <*> was kicked” pattern" },
    ],
    rules: [
      {
        ruleId: "rb",
        key: "occurrenceCount|lessThan|1",
        itemId: "b",
        itemLabel: "“Player <*> was kicked” pattern",
        where: "“Player <*> was kicked” pattern",
        state: "fail" as const,
        deciding: true,
        rule: "Occurrences is less than 1",
        text: "“Player <*> was kicked” pattern: occurrences 1, expected less than 1",
        field: "occurrenceCount",
        fieldLabel: "Occurrences",
        failing: true,
      },
      {
        ruleId: "ra",
        key: "occurrenceCount|lessThan|3",
        itemId: "a",
        itemLabel: "“Player <*> joined” pattern",
        where: "“Player <*> joined” pattern",
        state: "pass" as const,
        deciding: false,
        rule: "Occurrences is less than 3",
        text: "“Player <*> joined” pattern: Occurrences is less than 3",
        field: "occurrenceCount",
        fieldLabel: "Occurrences",
        failing: false,
      },
    ],
  };

  it("is the list row text, naming the item and the field label", () => {
    expect(
      runReason({ status: "unhealthy", result: failingResult(), explanation }),
    ).toBe(explanation.headline);
  });

  it("names the rule filter options by item and rule", () => {
    const options = ruleFilterOptions([run({ id: "1", status: "unhealthy", explanation })]);
    expect(options).toEqual([
      { key: "occurrenceCount|lessThan|1", text: "“Player <*> was kicked” pattern: Occurrences is less than 1", count: 1 },
    ]);
  });

  it("names each tab by its item", () => {
    const result = {
      metadata: {
        collectors: {
          a: { _collectorId: "logstream.pattern-occurrence", occurrenceCount: 2 },
          b: { _collectorId: "logstream.pattern-occurrence", occurrenceCount: 1 },
        },
      },
    };
    expect(
      collectorInfosForRun({ result, collectors: [], explanation }).map((info) => info.instanceLabel),
    ).toEqual(["“Player <*> joined” pattern", "“Player <*> was kicked” pattern"]);
  });
});

describe("findLastHealthyRun", () => {
  const target = run({ id: "t", status: "unhealthy", timestamp: at(10), sourceId: "sat-1" });
  it("picks the newest older healthy run at the same location and environment", () => {
    const runs = [
      run({ id: "a", timestamp: at(2), sourceId: "sat-1" }),
      run({ id: "b", timestamp: at(8), sourceId: "sat-1" }),
      run({ id: "c", timestamp: at(9), sourceId: "sat-2" }),
      run({ id: "d", timestamp: at(9), sourceId: "sat-1", status: "degraded" }),
      run({ id: "e", timestamp: at(11), sourceId: "sat-1" }),
      run({ id: "f", timestamp: at(9), sourceId: "sat-1", environmentId: "prod" }),
      target,
    ];
    expect(findLastHealthyRun({ runs, run: target })?.id).toBe("b");
  });

  it("returns undefined when none is loaded", () => {
    expect(findLastHealthyRun({ runs: [target], run: target })).toBeUndefined();
  });
});

describe("buildLocationStrip", () => {
  it("groups by location, oldest first, failing-now rows first", () => {
    const strip = buildLocationStrip({
      runs: [
        run({ id: "l2", timestamp: at(2) }),
        run({ id: "l1", timestamp: at(1), status: "unhealthy", result: failingResult() }),
        run({ id: "s1", timestamp: at(1), sourceId: "sat", sourceLabel: "EU" }),
        run({ id: "s2", timestamp: at(2), sourceId: "sat", sourceLabel: "EU", status: "unhealthy", result: transportResult }),
      ],
    });
    expect(strip.failingLocations).toBe(1);
    expect(strip.rows.map((row) => row.label)).toEqual(["EU", "Local"]);
    expect(strip.rows[0]?.cells.map((cell) => cell.verdict)).toEqual(["passed", "transportFailure"]);
    expect(strip.rows[1]?.cells.map((cell) => cell.runId)).toEqual(["l1", "l2"]);
  });

  it("caps each row at the newest cells", () => {
    const runs = Array.from({ length: 10 }, (_, index) => run({ id: `r${index}`, timestamp: at(index) }));
    expect(buildLocationStrip({ runs, maxCells: 3 }).rows[0]?.cells.map((cell) => cell.runId)).toEqual([
      "r7",
      "r8",
      "r9",
    ]);
  });
});

describe("collector info", () => {
  const collectors = [
    {
      id: "healthcheck-http.request",
      displayName: "HTTP request",
      configSchema: {},
      resultSchema: {},
      allowMultiple: false,
      result: { assertable: [], defaults: [], viewer: "healthcheck.sqlResultGrid" },
    },
  ] as unknown as CollectorDto[];

  it("maps entries to their collector label, contract and viewer", () => {
    const result = failingResult();
    expect(collectorInfosForRun({ result, collectors })[0]).toMatchObject({ entryId: "e1", label: "HTTP request" });
    expect(viewerKindsForRun({ result, collectors }).get("e1")).toBe("healthcheck.sqlResultGrid");
    expect(collectorInfosForRun({ result, collectors: [] })[0]?.label).toBe("Unknown check item");
  });
});
