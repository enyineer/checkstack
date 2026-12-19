import { describe, expect, it } from "bun:test";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { bodyKindOf, changeBodyKind, formatJson, headerValue, jsonProblem, withBody, withHeader } from "./body.logic";

const step = (patch: Partial<RequestStep>): RequestStep => ({
  type: "request",
  id: "a",
  name: "a",
  method: "POST",
  url: "https://x.test",
  ...patch,
});

describe("bodyKindOf", () => {
  it("no body and no JSON content type is none", () => {
    expect(bodyKindOf({ step: step({}) })).toBe("none");
  });

  it("goes by the content type first, then by how the body looks", () => {
    expect(bodyKindOf({ step: step({ body: "a=1", headers: [{ name: "content-type", value: "application/json" }] }) })).toBe("json");
    expect(bodyKindOf({ step: step({ body: "{}", headers: [{ name: "Content-Type", value: "text/plain" }] }) })).toBe("text");
    expect(bodyKindOf({ step: step({ body: '{"a":1}' }) })).toBe("json");
    expect(bodyKindOf({ step: step({ body: "a=1&b=2" }) })).toBe("text");
  });
});

describe("jsonProblem", () => {
  it("accepts JSON, an empty body and a reference where a value goes", () => {
    expect(jsonProblem({ text: '{"a":1}' })).toBeUndefined();
    expect(jsonProblem({ text: "" })).toBeUndefined();
    expect(jsonProblem({ text: '{"p":"${{ env.PW }}"}' })).toBeUndefined();
    expect(jsonProblem({ text: '{"id": ${{ steps.a.id }} }' })).toBeUndefined();
  });

  it("reports text that is not JSON", () => {
    expect(jsonProblem({ text: '{"a":' })).toBeDefined();
    expect(jsonProblem({ text: "not json" })).toBeDefined();
  });
});

describe("formatJson", () => {
  it("pretty prints valid JSON and leaves the rest", () => {
    expect(formatJson({ text: '{"a":1}' })).toBe('{\n  "a": 1\n}');
    expect(formatJson({ text: '{"id": ${{ steps.a.id }} }' })).toBeUndefined();
  });
});

describe("changeBodyKind", () => {
  it("JSON adds the content type once", () => {
    const next = changeBodyKind({ step: step({}), kind: "json" });
    expect(headerValue({ headers: next.headers, name: "content-type" })).toBe("application/json");
    const again = changeBodyKind({ step: next, kind: "json" });
    expect(again.headers).toHaveLength(1);
  });

  it("None removes the body and keeps the headers", () => {
    const next = changeBodyKind({ step: step({ body: "x", headers: [{ name: "A", value: "1" }] }), kind: "none" });
    expect("body" in next).toBe(false);
    expect(next.headers).toHaveLength(1);
  });

  it("withBody stores nothing for an empty text", () => {
    expect("body" in withBody({ step: step({ body: "x" }), body: "" })).toBe(false);
    expect(withBody({ step: step({}), body: "y" }).body).toBe("y");
  });

  it("withHeader keeps the case of an existing name", () => {
    expect(withHeader({ headers: [{ name: "content-type", value: "a" }], name: "Content-Type", value: "b" })).toEqual([
      { name: "content-type", value: "b" },
    ]);
  });
});
