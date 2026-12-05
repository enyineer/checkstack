import { describe, expect, it } from "bun:test";
import { signInPathReturningTo } from "./routes";

describe("signInPathReturningTo", () => {
  it("builds the sign-in path with an encoded returnTo", () => {
    expect(signInPathReturningTo({ returnPath: "/dashboards/a b" })).toBe(
      "/auth/login?returnTo=%2Fdashboards%2Fa+b",
    );
  });
});
