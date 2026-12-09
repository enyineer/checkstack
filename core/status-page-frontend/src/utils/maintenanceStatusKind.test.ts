import { describe, expect, it } from "bun:test";
import {
  maintenanceStatusLabel,
  maintenanceStatusKind,
} from "./maintenanceStatusKind";

describe("maintenanceStatusKind", () => {
  it("maps each maintenance status to its canonical status (matching badges.tsx)", () => {
    expect(maintenanceStatusKind("in_progress")).toBe("degraded");
    expect(maintenanceStatusKind("scheduled")).toBe("neutral");
    expect(maintenanceStatusKind("completed")).toBe("up");
    expect(maintenanceStatusKind("cancelled")).toBe("nodata");
  });

  it("does NOT render a live window as the grey nodata status (regression)", () => {
    // The public surfaces hardcoded `status-unknown` for EVERY status, so a
    // scheduled window read grey publicly.
    expect(maintenanceStatusKind("scheduled")).not.toBe("nodata");
    expect(maintenanceStatusKind("in_progress")).not.toBe("nodata");
  });

  it("keeps grey for a cancelled window, which genuinely is inert", () => {
    expect(maintenanceStatusKind("cancelled")).toBe("nodata");
  });

  it("falls back to the grey nodata status for unrecognized statuses", () => {
    expect(maintenanceStatusKind("weird")).toBe("nodata");
  });
});

describe("maintenanceStatusLabel", () => {
  it("matches the labels every other surface shows", () => {
    expect(maintenanceStatusLabel("in_progress")).toBe("In progress");
    expect(maintenanceStatusLabel("scheduled")).toBe("Scheduled");
    expect(maintenanceStatusLabel("completed")).toBe("Completed");
    expect(maintenanceStatusLabel("cancelled")).toBe("Cancelled");
  });

  it("falls back to a readable form of an unrecognized status", () => {
    expect(maintenanceStatusLabel("some_state")).toBe("some state");
  });
});
