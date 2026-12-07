import { describe, expect, it } from "bun:test";
import { worstSystemHealth } from "./HealthFaviconStatusSource";

describe("worstSystemHealth", () => {
  it("picks the worst system (down beats degraded)", () => {
    expect(
      worstSystemHealth({
        statuses: {
          a: { status: "healthy" },
          b: { status: "degraded" },
          c: { status: "unhealthy" },
        },
      }),
    ).toBe("down");
  });

  it("maps never-run systems to nodata", () => {
    expect(
      worstSystemHealth({ statuses: { a: { status: "unknown" } } }),
    ).toBe("nodata");
  });

  it("is up when every system is healthy, undefined when empty", () => {
    expect(worstSystemHealth({ statuses: { a: { status: "healthy" } } })).toBe("up");
    expect(worstSystemHealth({ statuses: {} })).toBeUndefined();
  });
});
