import { describe, expect, it } from "bun:test";
import {
  isMeasuredField,
  niceCeiling,
  readableJsonPath,
  ruleSentence,
  ruleSubject,
  ruleValueText,
  suggestMeasuredBound,
} from "./sentence";

describe("readableJsonPath", () => {
  it("drops the root and bracket quotes", () => {
    expect(readableJsonPath("$.completed")).toBe("completed");
    expect(readableJsonPath("$.items[*].ok")).toBe("items[*].ok");
    expect(readableJsonPath("$['content type'].x")).toBe("content type.x");
    expect(readableJsonPath('$["a"][0]')).toBe("a[0]");
  });

  it("is undefined for the whole value", () => {
    expect(readableJsonPath("$")).toBeUndefined();
    expect(readableJsonPath(" ")).toBeUndefined();
    expect(readableJsonPath(undefined)).toBeUndefined();
  });
});

describe("ruleSubject", () => {
  it("names a path as a field of its source", () => {
    expect(ruleSubject({ label: "Response body", jsonPath: "$.completed" })).toBe(
      "field completed in the response body",
    );
  });

  it("keeps an acronym label's case", () => {
    expect(ruleSubject({ label: "HTTP headers", jsonPath: "$.etag" })).toBe("field etag in the HTTP headers");
  });

  it("always says the quantifier", () => {
    expect(ruleSubject({ label: "Response body", jsonPath: "$.items[*].ok", match: "any" })).toBe(
      "any value of field items[*].ok in the response body",
    );
    expect(ruleSubject({ label: "Tags", match: "index", index: 2 })).toBe("item 2 of Tags");
  });
});

describe("ruleValueText", () => {
  it("never quotes numbers", () => {
    expect(ruleValueText({ value: 400 })).toBe("400");
    expect(ruleValueText({ value: "400" })).toBe("400");
    expect(ruleValueText({ value: 22, unit: "ms" })).toBe("22 ms");
  });

  it("quotes text, and numeric text compared as text", () => {
    expect(ruleValueText({ value: "ok" })).toBe('"ok"');
    expect(ruleValueText({ value: "400", expectedType: "string" })).toBe('"400"');
  });

  it("clips long values", () => {
    expect(ruleValueText({ value: "x".repeat(100) }).length).toBe(60);
  });
});

describe("ruleSentence", () => {
  it("reads as plain language", () => {
    expect(ruleSentence({ label: "Status code", operator: "lessThan", value: 400 })).toBe(
      "Status code is less than 400",
    );
    expect(ruleSentence({ label: "Response body", jsonPath: "$.completed", operator: "isFalse" })).toBe(
      "Field completed in the response body is false",
    );
    expect(
      ruleSentence({ label: "Response body", jsonPath: "$.items[*].type", match: "every", operator: "equals", value: "all" }),
    ).toBe('Every value of field items[*].type in the response body is "all"');
    expect(ruleSentence({ label: "Response time", operator: "lessThan", value: 60, unit: "ms" })).toBe(
      "Response time is less than 60 ms",
    );
  });
});

describe("measured readings", () => {
  it("rounds a bound up to a round number", () => {
    expect(niceCeiling(55)).toBe(60);
    expect(niceCeiling(1200)).toBe(1500);
    expect(niceCeiling(0.3)).toBe(0.3);
    expect(niceCeiling(10)).toBe(10);
  });

  it("knows which fields are measurements", () => {
    expect(isMeasuredField({ kind: "duration", unit: "ms" })).toBe(true);
    expect(isMeasuredField({ kind: "bytes" })).toBe(true);
    expect(isMeasuredField({ kind: "number", unit: "rows" })).toBe(true);
    expect(isMeasuredField({ kind: "number" })).toBe(false);
    expect(isMeasuredField({ kind: "enum" })).toBe(false);
    expect(isMeasuredField(undefined)).toBe(false);
  });

  it("suggests about 2-3x headroom", () => {
    expect(suggestMeasuredBound({ value: 22, kind: "duration" })).toEqual({ operator: "lessThan", value: 60 });
    expect(suggestMeasuredBound({ value: 480, kind: "duration" })).toEqual({ operator: "lessThan", value: 1500 });
    expect(suggestMeasuredBound({ value: 45, kind: "percent" })).toEqual({ operator: "lessThanOrEqual", value: 100 });
    expect(suggestMeasuredBound({ value: 0, kind: "duration" })).toEqual({ operator: "equals", value: 0 });
  });
});
