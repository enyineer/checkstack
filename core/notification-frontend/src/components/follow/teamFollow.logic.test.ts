import { describe, expect, it } from "bun:test";
import type { FollowState } from "@checkstack/notification-common";
import { teamFollowRowState } from "./teamFollow.logic";

const base: FollowState = {
  targetTypeId: "catalog.system",
  resourceKey: "s1",
  direct: null,
  alertTypes: [],
};

describe("teamFollowRowState", () => {
  it("is unchecked while loading and when nothing is set", () => {
    expect(teamFollowRowState(undefined)).toEqual({ checked: false, locked: false });
    expect(teamFollowRowState(base)).toEqual({ checked: false, locked: false });
  });

  it("checks the team's own follow", () => {
    expect(
      teamFollowRowState({
        ...base,
        direct: { mode: "follow", alertTypeIds: null, minImportance: "info" },
      }).checked,
    ).toBe(true);
  });

  it("locks a mute so a click never replaces it", () => {
    expect(
      teamFollowRowState({
        ...base,
        direct: { mode: "mute", alertTypeIds: null, minImportance: "info" },
      }),
    ).toEqual({ checked: false, locked: true, hint: "Muted by this team" });
  });

  it("names a broader follow that already covers the resource", () => {
    const row = teamFollowRowState({
      ...base,
      alertTypes: [
        {
          alertTypeId: "incident.opened",
          state: "following",
          via: { targetTypeId: "catalog.group", resourceKey: "g1", label: "Payments" },
        },
      ],
    });
    expect(row).toEqual({ checked: false, locked: false, hint: "Included, because it follows Payments" });
  });
});
