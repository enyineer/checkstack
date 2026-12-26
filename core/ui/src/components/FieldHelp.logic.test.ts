import { describe, expect, it } from "bun:test";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import { parseFieldHelp, resolveDocsUrl } from "./FieldHelp.logic";

describe("resolveDocsUrl", () => {
  it("keeps a same-origin docs path", () => {
    const path = docsPath({ slug: APP_DOC_SLUGS.automations, anchor: "triggers" });
    expect(resolveDocsUrl({ docsPath: path })).toBe(path);
  });
  it("rejects missing paths and anything that is not a docs path", () => {
    expect(resolveDocsUrl({ docsPath: undefined })).toBeUndefined();
    expect(resolveDocsUrl({ docsPath: "https://evil.test" })).toBeUndefined();
    expect(resolveDocsUrl({ docsPath: "/api/secret" })).toBeUndefined();
  });
});

describe("parseFieldHelp", () => {
  it("accepts a summary-only object", () => {
    expect(parseFieldHelp({ summary: "Hi" })?.summary).toBe("Hi");
  });
  it("drops blanks and rejects objects without a summary", () => {
    expect(parseFieldHelp({ summary: "  ", details: "x" })).toBeUndefined();
    expect(parseFieldHelp("nope")).toBeUndefined();
    expect(parseFieldHelp(null)).toBeUndefined();
    expect(parseFieldHelp({ summary: "a", example: "" })?.example).toBeUndefined();
  });
});
