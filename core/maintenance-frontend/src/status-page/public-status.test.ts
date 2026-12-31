import { describe, expect, it } from "bun:test";
import { MaintenanceStatusEnum } from "@checkstack/maintenance-common";
import { presentMaintenanceStatus } from "../utils/badges";
import { maintenanceStatusKind, maintenanceStatusLabel } from "./public-status";

describe("maintenanceStatusKind", () => {
  it("maps each maintenance status to its status", () => {
    expect(maintenanceStatusKind("in_progress")).toBe("maintenance");
    expect(maintenanceStatusKind("scheduled")).toBe("neutral");
    expect(maintenanceStatusKind("completed")).toBe("neutral");
    expect(maintenanceStatusKind("cancelled")).toBe("neutral");
  });

  it("is the app's own mapping for every status (cannot drift)", () => {
    for (const status of MaintenanceStatusEnum.options) {
      expect(maintenanceStatusKind(status)).toBe(presentMaintenanceStatus(status).status);
      expect(maintenanceStatusLabel(status)).toBe(presentMaintenanceStatus(status).label);
    }
  });

  it("does NOT render a live window as the gray nodata status (regression)", () => {
    // The public surfaces hardcoded `status-unknown` for EVERY status, so a
    // scheduled window read gray publicly.
    expect(maintenanceStatusKind("scheduled")).not.toBe("nodata");
    expect(maintenanceStatusKind("in_progress")).not.toBe("nodata");
  });

  it("falls back to nodata and a readable label for an unknown status", () => {
    expect(maintenanceStatusKind("weird")).toBe("nodata");
    expect(maintenanceStatusLabel("some_thing")).toBe("some thing");
  });
});
