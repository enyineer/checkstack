import { describe, expect, it } from "bun:test";
import { buildRequestExamples, encodeQueryPairs, encodeQueryString } from "./snippets";

describe("encodeQueryString", () => {
  it("uses bracket notation for nested objects and indexed arrays", () => {
    expect(
      encodeQueryPairs({ input: { filter: { status: "open" }, ids: ["a", "b"], n: 2, on: false, skip: null } }),
    ).toEqual([
      ["filter[status]", "open"],
      ["ids[0]", "a"],
      ["ids[1]", "b"],
      ["n", "2"],
      ["on", "false"],
    ]);
  });
  it("url-encodes values only", () => {
    expect(encodeQueryString({ input: { q: "a b&c" } })).toBe("q=a%20b%26c");
    expect(encodeQueryString({ input: undefined })).toBe("");
  });
});

describe("buildRequestExamples", () => {
  const common = { baseUrl: "http://localhost:5173/", plugin: "catalog", procedure: "listSystems" };
  it("builds a GET with a query string and a typed SDK call", () => {
    const out = buildRequestExamples({
      ...common,
      path: "/rest/catalog/v1/listSystems",
      encoding: "query",
      input: { query: "api", limit: 10 },
    });
    expect(out.method).toBe("GET");
    expect(out.url).toBe("http://localhost:5173/rest/catalog/v1/listSystems?query=api&limit=10");
    expect(out.curl).toContain("curl 'http://localhost:5173/rest/catalog/v1/listSystems?query=api&limit=10'");
    expect(out.curl).toContain('Authorization: Bearer $CHECKSTACK_API_KEY');
    expect(out.curl).not.toContain("-d ");
    expect(out.sdk).toContain('baseUrl: "http://localhost:5173/rest"');
    expect(out.sdk).toContain("client.catalog.listSystems({");
    expect(out.fetch).toContain('method: "GET"');
    expect(out.fetch).not.toContain("body:");
  });
  it("builds a POST with a JSON body and quotes hyphenated plugin ids", () => {
    const out = buildRequestExamples({
      baseUrl: "https://ck.example.com",
      path: "/rest/script-packages/v1/addPackage",
      encoding: "body",
      input: { name: "it's" },
      plugin: "script-packages",
      procedure: "addPackage",
    });
    expect(out.method).toBe("POST");
    expect(out.curl).toContain("-X POST");
    expect(out.curl).toContain("Content-Type: application/json");
    expect(out.curl).toContain(`"name": "it'\\''s"`);
    expect(out.fetch).toContain("body: JSON.stringify(");
    expect(out.sdk).toContain('client["script-packages"].addPackage(');
  });
  it("calls the SDK without arguments for an endpoint with no input", () => {
    const out = buildRequestExamples({ ...common, path: "/rest/x/v1/y", encoding: "query", input: undefined });
    expect(out.sdk).toContain("listSystems()");
    expect(out.url).toBe("http://localhost:5173/rest/x/v1/y");
  });
});
