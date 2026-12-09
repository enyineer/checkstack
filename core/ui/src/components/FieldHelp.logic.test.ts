import { describe, expect, it } from "bun:test";
import { DOCS_ROOT_URL, parseFieldHelp, resolveDocsUrl } from "./FieldHelp.logic";

describe("resolveDocsUrl", () => {
  it("joins the docs root and the path", () => {
    expect(resolveDocsUrl({ docsPath: "/user-guide/x/" })).toBe(
      `${DOCS_ROOT_URL}/user-guide/x/`,
    );
  });
  it("tolerates a trailing slash on the root", () => {
    expect(resolveDocsUrl({ docsPath: "/a/", root: "https://d.test/" })).toBe(
      "https://d.test/a/",
    );
  });
  it("rejects missing and non-rooted paths", () => {
    expect(resolveDocsUrl({ docsPath: undefined })).toBeUndefined();
    expect(resolveDocsUrl({ docsPath: "https://evil.test" })).toBeUndefined();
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
