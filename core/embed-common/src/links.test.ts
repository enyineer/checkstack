import { describe, expect, it } from "bun:test";

import { isAllowedWidgetLink, isAllowedWidgetOpenUrl } from "./links";

/**
 * The link scheme allow-list. A widget link or `openUrl` is rendered by a host
 * frontend the server does not control, so the server enforces the allow-list
 * before the value leaves Checkstack.
 */
describe("isAllowedWidgetLink", () => {
  it("allows http(s) and mailto, rejects every other scheme", () => {
    expect(isAllowedWidgetLink({ url: "https://x/y" })).toBe(true);
    expect(isAllowedWidgetLink({ url: "http://x/y" })).toBe(true);
    expect(isAllowedWidgetLink({ url: "mailto:a@b.c" })).toBe(true);
    expect(isAllowedWidgetLink({ url: "javascript:alert(1)" })).toBe(false);
    expect(isAllowedWidgetLink({ url: "data:text/html,x" })).toBe(false);
    expect(isAllowedWidgetLink({ url: "not a url" })).toBe(false);
  });
});

describe("isAllowedWidgetOpenUrl", () => {
  it("allows a root-relative path and an allowed absolute URL", () => {
    expect(isAllowedWidgetOpenUrl({ url: "/checkstack/systems/1" })).toBe(true);
    expect(isAllowedWidgetOpenUrl({ url: "https://x/y" })).toBe(true);
  });

  it("rejects a protocol-relative URL, including a backslash variant", () => {
    expect(isAllowedWidgetOpenUrl({ url: "//evil.com" })).toBe(false);
    expect(isAllowedWidgetOpenUrl({ url: "/\\evil.com" })).toBe(false);
    expect(isAllowedWidgetOpenUrl({ url: "\\evil.com" })).toBe(false);
  });

  it("rejects a dangerous scheme", () => {
    expect(isAllowedWidgetOpenUrl({ url: "javascript:alert(1)" })).toBe(false);
  });
});
