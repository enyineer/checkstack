import { describe, expect, it } from "bun:test";
import { faviconStatus, faviconTitlePrefix } from "./worst-status-favicon.logic";

describe("faviconStatus", () => {
  it("shows the worst of down and degraded", () => {
    expect(faviconStatus({ reports: ["degraded", "down", "up"] })).toBe("down");
  });

  it("ignores no data (M15): no data alone shows the plain mark", () => {
    expect(faviconStatus({ reports: ["nodata"] })).toBeUndefined();
    expect(faviconStatus({ reports: ["nodata", "degraded"] })).toBe("degraded");
  });

  it("shows maintenance only when nothing is worse", () => {
    expect(faviconStatus({ reports: ["maintenance", "up"] })).toBe("maintenance");
    expect(faviconStatus({ reports: ["maintenance", "degraded"] })).toBe("degraded");
  });

  it("is the plain mark for up, paused or no reports", () => {
    expect(faviconStatus({ reports: ["up", "paused", undefined] })).toBeUndefined();
    expect(faviconStatus({ reports: [] })).toBeUndefined();
  });
});

describe("faviconTitlePrefix", () => {
  it("prefixes the title only for down and degraded", () => {
    expect(faviconTitlePrefix({ status: "down" })).toBe("Systems down · ");
    expect(faviconTitlePrefix({ status: "degraded" })).toBe("Systems degraded · ");
    expect(faviconTitlePrefix({ status: "maintenance" })).toBeUndefined();
    expect(faviconTitlePrefix({ status: undefined })).toBeUndefined();
  });
});
