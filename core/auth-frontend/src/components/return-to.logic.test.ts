import { describe, expect, it } from "bun:test";
import { safeReturnPath } from "./return-to.logic";

const of = (returnTo: string) =>
  safeReturnPath({ search: `?${new URLSearchParams({ returnTo })}` });

describe("safeReturnPath", () => {
  it("returns a same-origin path with its query and hash", () => {
    expect(of("/dashboards/abc")).toBe("/dashboards/abc");
    expect(of("/dashboards/abc?from=now-1h#p")).toBe("/dashboards/abc?from=now-1h#p");
  });

  it("falls back to / without a returnTo", () => {
    expect(safeReturnPath({ search: "" })).toBe("/");
  });

  it("never redirects off-origin", () => {
    for (const value of [
      "https://evil.example/x",
      "//evil.example/x",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "dashboards/abc",
      "/foo\nbar",
      "/.//evil.example/login",
      "/x/..//evil.example",
      "/%2e//evil.example",
    ]) {
      expect(of(value)).toBe("/");
    }
  });

  it("does not loop back into the auth pages", () => {
    expect(of("/auth/login")).toBe("/");
  });
});
