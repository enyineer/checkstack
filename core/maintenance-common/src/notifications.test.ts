import { describe, expect, it } from "bun:test";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import {
  maintenanceAlertType,
  maintenanceFollowSubject,
  maintenanceTarget,
} from "./notifications";

describe("maintenanceFollowSubject", () => {
  it("is the maintenance with its deduplicated affected systems as parents", () => {
    expect(
      maintenanceFollowSubject({ maintenanceId: "x-1", systemIds: ["s-a", "s-b", "s-a"] }),
    ).toEqual({
      targetTypeId: "maintenance.maintenance",
      resourceKey: "x-1",
      parents: [
        { targetTypeId: catalogSystemTarget.targetTypeId, resourceKey: "s-a" },
        { targetTypeId: catalogSystemTarget.targetTypeId, resourceKey: "s-b" },
      ],
    });
  });

  it("keeps an empty parent list for a maintenance without systems", () => {
    expect(maintenanceFollowSubject({ maintenanceId: "x-2", systemIds: [] }).parents).toEqual(
      [],
    );
  });

  it("is about the maintenance target, which hangs under catalog systems", () => {
    expect(maintenanceTarget.parents?.targetTypeId).toBe(
      catalogSystemTarget.targetTypeId,
    );
    expect(maintenanceAlertType.aboutTargets).toEqual([maintenanceTarget]);
  });
});
