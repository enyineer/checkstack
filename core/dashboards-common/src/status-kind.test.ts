import { describe, expect, it } from "bun:test";
import { dashboardStatusToKind } from "./status-kind";

describe("dashboardStatusToKind", () => {
  it("maps every dashboard status onto a status kind", () => {
    expect(dashboardStatusToKind({ status: "healthy" })).toBe("up");
    expect(dashboardStatusToKind({ status: "degraded" })).toBe("degraded");
    expect(dashboardStatusToKind({ status: "unhealthy" })).toBe("down");
    expect(dashboardStatusToKind({ status: "unknown" })).toBe("nodata");
    expect(dashboardStatusToKind({ status: "maintenance" })).toBe(
      "maintenance",
    );
  });
});
