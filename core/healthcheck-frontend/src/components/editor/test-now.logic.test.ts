import { describe, expect, it } from "bun:test";
import type { CollectorDto } from "@checkstack/healthcheck-common";
import { draftViewerKinds, ruleFromPick } from "./test-now.logic";

describe("draftViewerKinds", () => {
  it("maps entries whose collector names a viewer", () => {
    const collectors = [
      { id: "tls.cert", result: { assertable: [], defaults: [], viewer: "tlsCertificateChain" } },
      { id: "http.request", result: { assertable: [], defaults: [] } },
    ] as unknown as CollectorDto[];
    const kinds = draftViewerKinds({
      entries: [
        { id: "e1", collectorId: "tls.cert" },
        { id: "e2", collectorId: "http.request" },
      ],
      collectors,
    });
    expect([...kinds]).toEqual([["e1", "tlsCertificateChain"]]);
  });
});

describe("ruleFromPick", () => {
  const entryIds = ["e1"];

  it("turns a result-field pick into an equals rule on that entry", () => {
    expect(
      ruleFromPick({ pick: { sectionId: "e1", path: "$.statusCode", value: 503 }, entryIds, ruleId: "rule-1" }),
    ).toEqual({
      entryId: "e1",
      rule: { id: "rule-1", field: "statusCode", operator: "equals", value: 503, severity: "unhealthy" },
    });
  });

  it("turns a body pick into a JSONPath rule on the captured field", () => {
    expect(
      ruleFromPick({
        pick: { sectionId: "e1:body", path: "$.data.status", value: "ok" },
        entryIds,
        ruleId: "rule-2",
      }),
    ).toEqual({
      entryId: "e1",
      rule: { id: "rule-2", field: "body", jsonPath: "$.data.status", operator: "equals", value: "ok", severity: "unhealthy" },
    });
  });

  it("keeps a value-less suggestion without a value, and ignores foreign sections", () => {
    expect(
      ruleFromPick({
        pick: { sectionId: "e1", path: "$.ok", value: true, suggestedOperator: "isTrue" },
        entryIds,
        ruleId: "r",
      })?.rule,
    ).toEqual({ id: "r", field: "ok", operator: "isTrue", severity: "unhealthy" });
    expect(ruleFromPick({ pick: { sectionId: "other", path: "$.x", value: 1 }, entryIds, ruleId: "r" })).toBeUndefined();
    expect(ruleFromPick({ pick: { sectionId: "e1", path: "$", value: {} }, entryIds, ruleId: "r" })).toBeUndefined();
  });
});
