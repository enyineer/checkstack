import { describe, expect, it } from "bun:test";
import { evaluateRule, type ResultEnvelope } from "@checkstack/common";
import {
  defaultTestContext,
  dockedPanelMaxHeight,
  describeTestedFrom,
  sampleFingerprint,
  sampleValuesFor,
  skippedRulesNote,
  testAvailability,
} from "./test-panel.logic";

const result: ResultEnvelope = {
  verdict: "passed",
  summary: "ok",
  location: { label: "Local" },
  environment: { id: "e1", label: "Production" },
  sections: [
    { kind: "value", id: "entry-1", label: "HTTP request", value: { statusCode: 200 } },
    { kind: "body", id: "entry-1:body", label: "Body", text: "{}", byteLength: 2 },
  ],
};

describe("test panel", () => {
  it("defaults Test as to the first assigned system's first environment", () => {
    expect(
      defaultTestContext({
        systemIds: ["s1", "s2"],
        environments: [
          { id: "e2", systemIds: ["s2"] },
          { id: "e1", systemIds: ["s1", "s2"] },
        ],
      }),
    ).toEqual({ systemId: "s1", environmentId: "e1" });
    expect(defaultTestContext({ systemIds: [], environments: [] })).toEqual({});
  });

  it("goes stale when the target config or the test context changes, not when rules change", () => {
    const entry = { id: "e", collectorId: "c", config: {} };
    const withoutRules = [{ ...entry, assertions: [] }];
    const withRules = [{ ...entry, assertions: [{ field: "x", operator: "exists" }] }];
    const base = {
      strategyId: "http",
      strategyConfig: { url: "https://a" },
      collectors: withoutRules,
      context: { environmentId: "e1" },
    };
    const fingerprint = sampleFingerprint(base);
    expect(
      sampleFingerprint({ ...base, collectors: withRules }),
    ).toBe(fingerprint);
    expect(sampleFingerprint({ ...base, strategyConfig: { url: "https://b" } })).not.toBe(fingerprint);
    expect(sampleFingerprint({ ...base, context: { environmentId: "e2" } })).not.toBe(fingerprint);
  });

  it("reads one check item's sample values", () => {
    expect(sampleValuesFor({ result, entryId: "entry-1" })).toEqual({ statusCode: 200, body: "{}" });
    expect(sampleValuesFor({ result, entryId: "missing" })).toBeUndefined();
    expect(sampleValuesFor({ result: undefined, entryId: "entry-1" })).toBeUndefined();
  });

  it("describes where and when the sample came from", () => {
    expect(describeTestedFrom({ result, testedAt: 0, now: 120_000 })).toBe("Tested from Local, Production, 2 min ago");
  });
});

describe("dockedPanelMaxHeight", () => {
  it("fits the scroll container below the app header, not the viewport (result must not be clipped)", () => {
    // A 900px viewport with a 132px header: main is 768px tall.
    expect(dockedPanelMaxHeight({ scrollParentHeight: 768, stickyTop: 16, bottomGap: 16 })).toBe(736);
  });

  it("never collapses below the minimum", () => {
    expect(dockedPanelMaxHeight({ scrollParentHeight: 100, stickyTop: 16, bottomGap: 16 })).toBe(240);
  });
});

describe("sampleValuesFor captured sections", () => {
  const withBody: ResultEnvelope = {
    verdict: "passed",
    summary: "ok",
    sections: [
      { kind: "value", id: "e1", label: "HTTP request", value: { statusCode: 200 } },
      { kind: "body", id: "e1:body", label: "Body", text: '{"slides":[{"title":"A"}]}', byteLength: 26 },
      { kind: "headers", id: "e1:headers", label: "Headers", entries: [["content-type", "application/json"]] },
      { kind: "body", id: "e2:body", label: "Other", text: "{}", byteLength: 2 },
    ],
  };

  it("merges the captured body back so a picked body rule passes live (not 'not found')", () => {
    const values = sampleValuesFor({ result: withBody, entryId: "e1" });
    expect(values).toEqual({
      statusCode: 200,
      body: '{"slides":[{"title":"A"}]}',
      headers: { "content-type": "application/json" },
    });
    const outcome = evaluateRule({
      rule: { id: "r", field: "body", jsonPath: "$.slides[0].title", operator: "equals", value: "A", expectedType: "string", optional: false },
      result: values ?? {},
    });
    expect(outcome.state).toBe("pass");
  });

  it("leaves out a cut or binary body (not what the server graded)", () => {
    const cut: ResultEnvelope = {
      ...withBody,
      sections: [
        { kind: "value", id: "e1", label: "HTTP request", value: {} },
        { kind: "body", id: "e1:body", label: "Body", text: "{", byteLength: 900, truncatedAt: 1 },
      ],
    };
    expect(sampleValuesFor({ result: cut, entryId: "e1" })).toEqual({});
  });
});

describe("testAvailability", () => {
  const ok = { typePicked: true, mayTest: true, canManageCheck: true, configValid: true };

  it("runs when everything holds", () => {
    expect(testAvailability(ok)).toEqual({ canRun: true });
  });

  it("blocks a saved check the person cannot edit instead of letting the call 403", () => {
    // Regression: a team member with Editor on one of the check's two systems
    // could press Test now on the read-only check and got a 403.
    expect(testAvailability({ ...ok, canManageCheck: false })).toEqual({
      canRun: false,
      reason: "You can only test a health check you can edit.",
    });
  });

  it("explains each other reason in order", () => {
    expect(testAvailability({ ...ok, typePicked: false })).toMatchObject({ reason: "Choose what to check first." });
    expect(testAvailability({ ...ok, mayTest: false })).toMatchObject({ reason: "You cannot test health checks." });
    expect(testAvailability({ ...ok, configValid: false })).toMatchObject({
      reason: "Fix the check type's settings first.",
    });
  });
});

describe("skippedRulesNote (UX re-check N4)", () => {
  it("says which unfinished rules a test ran without", () => {
    expect(skippedRulesNote({ skipped: [] })).toBeUndefined();
    expect(
      skippedRulesNote({
        skipped: ['HTTP request: Rule 1 in group "Any of": enter the expected value'],
      }),
    ).toBe(
      'Tested without 1 unfinished rule: HTTP request: Rule 1 in group "Any of": enter the expected value.',
    );
    expect(skippedRulesNote({ skipped: ["a", "b"] })).toBe("Tested without 2 unfinished rules: a; b.");
  });
});
