import { describe, expect, it } from "bun:test";
import { RuleOperatorSchema, type CollectorResultContractDto } from "@checkstack/common";
import { collectorItemLabels, explainRun, type EnvelopeCollectorInfo } from "./run-explanation";
import { runToResultEnvelope } from "./run-envelope";

const occurrenceContract: CollectorResultContractDto = {
  assertable: [
    { field: "occurrenceCount", label: "Occurrences", symptom: "had an unexpected value", kind: "number" },
    { field: "minutesSinceLastSeen", label: "Time since last seen", symptom: "had an unexpected value", kind: "duration", unit: "min" },
  ],
  defaults: [],
};

/** A stored pattern-occurrence entry as an OLD run stored it (raw-key message). */
function storedOccurrence({ count, limit, ruleId }: { count: number; limit: number; ruleId: string }) {
  const failed = count >= limit;
  return {
    occurrenceCount: count,
    minutesSinceLastSeen: 3,
    _collectorId: "logstream.pattern-occurrence",
    _assertionFailed: failed ? `occurrenceCount: expected to be less than ${limit}, got ${count}` : undefined,
    _assertions: [
      {
        key: `occurrenceCount|lessThan|${limit}`,
        field: "occurrenceCount",
        operator: "lessThan",
        value: String(limit),
        valueType: "number",
        passed: !failed,
        state: failed ? "fail" : "pass",
        actual: String(count),
        ruleId,
        ...(failed ? { message: `occurrenceCount: expected to be less than ${limit}, got ${count}` } : {}),
      },
    ],
    _verdict: { verdict: failed ? "unhealthy" : "healthy", decidedBy: failed ? [ruleId] : [], groups: [] },
  };
}

const playerRun = {
  status: "unhealthy",
  message: "Check failed: Assertion failed: occurrenceCount less than 1",
  metadata: {
    connected: true,
    collectors: {
      kicked: storedOccurrence({ count: 1, limit: 1, ruleId: "r-kicked" }),
      joined: storedOccurrence({ count: 2, limit: 3, ruleId: "r-joined" }),
      died: storedOccurrence({ count: 0, limit: 1, ruleId: "r-died" }),
    },
  },
};

const playerCollectors: EnvelopeCollectorInfo[] = [
  { entryId: "kicked", label: "Pattern occurrence", instanceLabel: "“Player <*> was kicked” pattern", order: 0, contract: occurrenceContract },
  { entryId: "joined", label: "Pattern occurrence", instanceLabel: "“Player <*> joined” pattern", order: 1, contract: occurrenceContract },
  { entryId: "died", label: "Pattern occurrence", instanceLabel: "“Player <*> died” pattern", order: 2, contract: occurrenceContract },
];

describe("explainRun", () => {
  it("names the failing item and says the rule in field labels", () => {
    const explanation = explainRun({ run: playerRun, collectors: playerCollectors });
    expect(explanation.headline).toBe(
      "“Player <*> was kicked” pattern: occurrences 1, expected less than 1",
    );
    expect(explanation.headline).not.toContain("occurrenceCount");
    // The number itself, so a problem can tell a worse value from a better one.
    expect(explanation.rules[0]?.measured).toEqual({ value: 1, worseWhen: "higher" });
  });

  it("measures nothing for a rule on equality, where no direction is worse", () => {
    const entry = storedOccurrence({ count: 1, limit: 1, ruleId: "r-kicked" });
    const run = {
      ...playerRun,
      metadata: {
        connected: true,
        collectors: {
          kicked: {
            ...entry,
            _assertions: entry._assertions.map((rule) => ({ ...rule, operator: "equals", value: "0" })),
          },
        },
      },
    };
    const [rule] = explainRun({ run, collectors: playerCollectors }).rules;
    expect(rule?.state).toBe("fail");
    expect(rule?.measured).toBeUndefined();
  });

  it("attributes every rule to its item, failing and deciding first", () => {
    const explanation = explainRun({ run: playerRun, collectors: playerCollectors });
    expect(explanation.rules.map((rule) => [rule.itemLabel, rule.state, rule.deciding])).toEqual([
      ["“Player <*> was kicked” pattern", "fail", true],
      ["“Player <*> joined” pattern", "pass", false],
      ["“Player <*> died” pattern", "pass", false],
    ]);
    expect(explanation.rules[1]?.text).toBe("“Player <*> joined” pattern: Occurrences is less than 3");
    expect(explanation.items.map((item) => item.label)).toEqual([
      "“Player <*> was kicked” pattern",
      "“Player <*> joined” pattern",
      "“Player <*> died” pattern",
    ]);
  });

  it("counts the other failing rules in the headline", () => {
    const run = {
      ...playerRun,
      metadata: {
        connected: true,
        collectors: {
          kicked: storedOccurrence({ count: 1, limit: 1, ruleId: "r-kicked" }),
          died: storedOccurrence({ count: 4, limit: 1, ruleId: "r-died" }),
        },
      },
    };
    expect(explainRun({ run, collectors: playerCollectors }).headline).toMatch(
      /occurrences \d, expected less than 1 \(and 1 more failing rule\)$/,
    );
  });

  it("words the field key when no contract labels it, and never names an item by its collector id", () => {
    const explanation = explainRun({ run: playerRun });
    expect(explanation.headline).toBe(
      "Unknown check item #1: occurrence count 1, expected less than 1",
    );
    for (const item of explanation.items) expect(item.label).not.toContain("logstream.");
  });

  it("says which item could not complete on a transport failure", () => {
    const explanation = explainRun({
      run: {
        status: "unhealthy",
        message: "Check failed",
        metadata: {
          connected: true,
          collectors: { a: { _collectorId: "healthcheck-http.request", _collectorError: "connect ECONNREFUSED" } },
        },
      },
      collectors: [{ entryId: "a", label: "HTTP request", instanceLabel: "GET http://localhost:1/x" }],
    });
    expect(explanation.headline).toBe("GET http://localhost:1/x could not complete: connection refused");
    expect(explanation.items[0]?.error).toBe("connection refused");
  });

  it("explains a run-level transport failure with its error", () => {
    const explanation = explainRun({
      run: {
        status: "unhealthy",
        message: "getaddrinfo ENOTFOUND x",
        metadata: { connected: false, error: "getaddrinfo ENOTFOUND x", transport: { stage: "dns" } },
      },
    });
    expect(explanation.headline).toBe("Could not look up x: the name does not exist");
  });

  it("has no headline for a passing run", () => {
    expect(explainRun({ run: { status: "healthy", metadata: { collectors: {} } } }).headline).toBeUndefined();
  });

  it("blames the member that held in a deciding None of group", () => {
    const explanation = explainRun({
      run: {
        status: "unhealthy",
        metadata: {
          collectors: {
            a: {
              statusCode: 500,
              _collectorId: "healthcheck-http.request",
              _assertions: [
                {
                  key: "k1",
                  field: "statusCode",
                  operator: "equals",
                  value: "500",
                  valueType: "number",
                  passed: true,
                  state: "pass",
                  actual: "500",
                  ruleId: "m1",
                  groupId: "g1",
                },
              ],
              _verdict: {
                verdict: "unhealthy",
                decidedBy: ["g1"],
                groups: [{ groupId: "g1", mode: "none", label: "Server errors", severity: "unhealthy", state: "fail" }],
              },
            },
          },
        },
      },
      collectors: [
        {
          entryId: "a",
          label: "HTTP request",
          contract: {
            assertable: [{ field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" }],
            defaults: [],
          },
        },
      ],
    });
    expect(explanation.rules[0]?.deciding).toBe(true);
    expect(explanation.headline).toBe(
      "HTTP request: Status code is 500 (got 500), but “Server errors” allows none of its rules to hold",
    );
  });
});

describe("collectorItemLabels", () => {
  it("numbers items that would read alike, in config order", () => {
    const labels = collectorItemLabels({
      entries: [{ entryId: "b" }, { entryId: "a" }, { entryId: "c" }],
      collectors: [
        { entryId: "a", label: "HTTP request", order: 0 },
        { entryId: "b", label: "HTTP request", order: 1 },
        { entryId: "c", label: "HTTP request", instanceLabel: "GET https://x/y", order: 2 },
      ],
    });
    expect(labels.get("a")).toBe("HTTP request #1");
    expect(labels.get("b")).toBe("HTTP request #2");
    expect(labels.get("c")).toBe("GET https://x/y");
  });

  it("keeps a unique name as is", () => {
    const labels = collectorItemLabels({
      entries: [{ entryId: "a" }],
      collectors: [{ entryId: "a", label: "HTTP request" }],
    });
    expect(labels.get("a")).toBe("HTTP request");
  });
});

describe("runToResultEnvelope with item names", () => {
  it("uses the explanation headline and names each section by its item", () => {
    const envelope = runToResultEnvelope({ run: playerRun, collectors: playerCollectors });
    expect(envelope.summary).toBe("“Player <*> was kicked” pattern: occurrences 1, expected less than 1");
    expect(envelope.sections.map((section) => section.label)).toEqual([
      "“Player <*> was kicked” pattern",
      "“Player <*> joined” pattern",
      "“Player <*> died” pattern",
    ]);
    expect(envelope.rules?.map((rule) => rule.itemLabel)).toEqual([
      "“Player <*> was kicked” pattern",
      "“Player <*> joined” pattern",
      "“Player <*> died” pattern",
    ]);
  });

  it("prefixes captured sections with their item when there are several", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "healthy",
        metadata: { collectors: { a: { statusCode: 200 }, b: { statusCode: 200 } } },
      },
      collectors: [
        { entryId: "a", label: "HTTP request", instanceLabel: "GET https://a/" },
        { entryId: "b", label: "HTTP request", instanceLabel: "GET https://b/" },
      ],
      captures: { a: { sections: [{ kind: "body", field: "body", text: "{}", byteLength: 2 }] } },
    });
    expect(envelope.sections.map((section) => section.label)).toContain("GET https://a/ · body");
  });
});

/** J-8: rule results read "occurrenceCount greaterThanOrEqual 1". */
describe("a failed rule in words", () => {
  /** What a reader must never see: a code operator, a camelCase field, a JSON path. */
  const CODE_WORD = /\b[a-z]+[A-Z]\w*\b|\$[.[]/;

  for (const operator of RuleOperatorSchema.options) {
    it(`${operator}: no operator, field name or path of the code`, () => {
      const run = {
        status: "unhealthy",
        metadata: {
          collectors: {
            a: {
              _collectorId: "x.y",
              responseTimeMs: 3,
              _assertions: [
                {
                  key: `k|${operator}`,
                  ruleId: "r1",
                  field: "responseTimeMs",
                  operator,
                  value: "1",
                  passed: false,
                  state: "fail",
                  actual: "3",
                },
              ],
              _verdict: { verdict: "unhealthy", decidedBy: ["r1"], groups: [] },
            },
          },
        },
      };
      const { headline, rules } = explainRun({
        run,
        collectors: [{ entryId: "a", collectorId: "x.y", label: "Query", instanceLabel: "Query" }],
      });
      expect(headline).toBeDefined();
      for (const text of [headline ?? "", ...rules.flatMap((rule) => [rule.text, rule.rule, rule.fieldLabel])]) {
        expect(text).not.toMatch(CODE_WORD);
      }
    });
  }
});

describe("a test's values", () => {
  const run = { status: "healthy", metadata: { collectors: { a: { _collectorId: "x.y", failureReason: "slow" } } } };
  const collectors: EnvelopeCollectorInfo[] = [
    {
      entryId: "a",
      collectorId: "x.y",
      label: "Flow",
      fields: [{ field: "failureReason", label: "Why it failed", value: "Too slow" }],
    },
  ];
  const at = "2026-01-01T00:00:00.000Z";
  const values = (valuesAsReceived: boolean) =>
    JSON.stringify(runToResultEnvelope({ run, at, location: { label: "Local" }, collectors, valuesAsReceived }));

  it("stay as received, because the editor grades rules on them; a stored run shows words", () => {
    expect(values(true)).toContain('"slow"');
    expect(values(false)).toContain('"Too slow"');
  });
});
