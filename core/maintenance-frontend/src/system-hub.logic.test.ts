import { describe, expect, it } from "bun:test";
import type { SystemSituation } from "@checkstack/catalog-common";
import {
  maintenanceSectionState,
  pickActiveMaintenance,
  scheduleMaintenancePath,
  systemMaintenancesQueryInput,
} from "./system-hub.logic";

function situationWith(
  maintenances: SystemSituation["response"]["maintenances"],
): SystemSituation {
  return {
    response: { incidents: [], maintenances },
  } as unknown as SystemSituation;
}

describe("maintenanceSectionState", () => {
  it("reports its content but adds no number to the badge of the Incidents tab", () => {
    expect(
      maintenanceSectionState({ maintenances: [{}, {}], loading: false }),
    ).toEqual({ visible: true, loading: false });
  });

  it("is hidden without windows", () => {
    expect(
      maintenanceSectionState({ maintenances: undefined, loading: true }),
    ).toEqual({ visible: false, loading: true });
  });
});

describe("pickActiveMaintenance", () => {
  it("returns the in-progress window only", () => {
    const base = {
      title: "t",
      startsAt: new Date(0),
      endsAt: null,
      href: "/maintenance/x",
    };
    const situation = situationWith([
      { ...base, id: "a", status: "scheduled" },
      { ...base, id: "b", status: "in_progress" },
    ]);
    expect(pickActiveMaintenance({ situation })?.id).toBe("b");
    expect(
      pickActiveMaintenance({
        situation: situationWith([{ ...base, id: "a", status: "scheduled" }]),
      }),
    ).toBeUndefined();
    expect(pickActiveMaintenance({ situation: undefined })).toBeUndefined();
  });
});

describe("hrefs and inputs", () => {
  it("builds the scoped create link and the shared query input", () => {
    expect(scheduleMaintenancePath({ systemId: "s1" })).toBe(
      "/maintenance/new?system=s1",
    );
    expect(scheduleMaintenancePath({})).toBe("/maintenance/new");
    expect(systemMaintenancesQueryInput({ systemId: "s1" })).toEqual({
      systemId: "s1",
      includeCompleted: true,
    });
  });
});
