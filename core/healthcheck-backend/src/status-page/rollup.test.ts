import { describe, test, expect } from "bun:test";
import { overallStatusLabel } from "@checkstack/status-page-common";
import { healthToStatusKind, statusBannerTitle } from "./rollup";

describe("healthToStatusKind", () => {
  test("maps the internal health enum to the app's status vocabulary", () => {
    expect(healthToStatusKind("healthy")).toBe("up");
    expect(healthToStatusKind("degraded")).toBe("degraded");
    expect(healthToStatusKind("unhealthy")).toBe("down");
    expect(healthToStatusKind("weird")).toBe("nodata");
  });
});

describe("statusBannerTitle", () => {
  test("renders a human title", () => {
    expect(statusBannerTitle("operational")).toBe("All systems operational");
    expect(statusBannerTitle("partial_outage")).toBe("Partial outage");
    // The banner and the page header use the same words.
    expect(statusBannerTitle("major_outage")).toBe(overallStatusLabel("major_outage"));
  });
});
