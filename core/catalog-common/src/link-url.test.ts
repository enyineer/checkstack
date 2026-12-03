import { describe, expect, it } from "bun:test";
import { isSafeLinkUrl, linkUrlSchema, safeLinkHref } from "./link-url";

describe("linkUrlSchema", () => {
  it.each([
    "https://example.com/runbook",
    "http://intranet.local:8080/x?y=1#z",
    "mailto:oncall@example.com",
    "tel:+491234",
  ])("accepts %s", (url) => {
    expect(linkUrlSchema.safeParse(url).success).toBe(true);
  });

  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "not a url",
  ])("rejects %s", (url) => {
    expect(linkUrlSchema.safeParse(url).success).toBe(false);
  });

  it("isSafeLinkUrl rejects unparseable input", () => {
    expect(isSafeLinkUrl("")).toBe(false);
  });
});

describe("safeLinkHref", () => {
  it("returns the serialized URL for safe schemes", () => {
    expect(safeLinkHref("https://example.com/a b")).toBe(
      "https://example.com/a%20b",
    );
    expect(safeLinkHref("mailto:x@example.com")).toBe("mailto:x@example.com");
  });
  it("returns undefined for dangerous or unparseable values", () => {
    expect(safeLinkHref("javascript:alert(1)")).toBeUndefined();
    expect(safeLinkHref(" JAVASCRIPT:alert(1)")).toBeUndefined();
    expect(safeLinkHref("data:text/html,x")).toBeUndefined();
    expect(safeLinkHref("vbscript:x")).toBeUndefined();
    expect(safeLinkHref("nope")).toBeUndefined();
  });
});
