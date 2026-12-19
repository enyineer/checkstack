import { describe, expect, it } from "bun:test";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import {
  incidentAlertType,
  incidentFollowSubject,
  incidentTarget,
} from "./notifications";

describe("incidentFollowSubject", () => {
  it("is the incident with its deduplicated affected systems as parents", () => {
    expect(
      incidentFollowSubject({ incidentId: "x-1", systemIds: ["s-a", "s-b", "s-a"] }),
    ).toEqual({
      targetTypeId: "incident.incident",
      resourceKey: "x-1",
      parents: [
        { targetTypeId: catalogSystemTarget.targetTypeId, resourceKey: "s-a" },
        { targetTypeId: catalogSystemTarget.targetTypeId, resourceKey: "s-b" },
      ],
    });
  });

  it("keeps an empty parent list for a incident without systems", () => {
    expect(incidentFollowSubject({ incidentId: "x-2", systemIds: [] }).parents).toEqual(
      [],
    );
  });

  it("is about the incident target, which hangs under catalog systems", () => {
    expect(incidentTarget.parents?.targetTypeId).toBe(
      catalogSystemTarget.targetTypeId,
    );
    expect(incidentAlertType.aboutTargets).toEqual([incidentTarget]);
  });
});
