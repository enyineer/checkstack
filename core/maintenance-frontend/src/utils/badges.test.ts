import { describe, expect, it } from "bun:test";
import { MaintenanceStatusEnum, maintenanceStatusToKind } from "@checkstack/maintenance-common";
import { maintenancePageStatus, presentMaintenanceStatus } from "./badges";

describe("presentMaintenanceStatus", () => {
  it("shows the mark of the platform in the list and on the page", () => {
    for (const status of MaintenanceStatusEnum.options) {
      const kind = maintenanceStatusToKind({ status });
      expect(presentMaintenanceStatus(status).status).toBe(kind);
      expect(maintenancePageStatus(status)).toEqual({ kind, label: presentMaintenanceStatus(status).label });
    }
    expect(presentMaintenanceStatus("in_progress")).toEqual({ status: "maintenance", label: "In progress" });
  });
});
