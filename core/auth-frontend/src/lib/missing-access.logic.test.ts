import { describe, expect, it } from "bun:test";
import {
  collectAccessTeams,
  describeMissingAccess,
} from "./missing-access.logic";

describe("describeMissingAccess", () => {
  it("names an Owner team to ask, as the brief words it", () => {
    expect(
      describeMissingAccess({
        subject: "this system",
        action: "edit",
        teams: [{ teamName: "Payments", role: "owner" }],
      }),
    ).toBe(
      "You can view this system but not edit it (needs the Editor role): ask an Owner of team Payments.",
    );
  });

  it("lists several owner teams and the system they come through", () => {
    expect(
      describeMissingAccess({
        subject: "this incident",
        action: "edit",
        teams: [
          { teamName: "Payments", role: "owner", via: "System Checkout" },
          { teamName: "SRE", role: "owner", via: "System Checkout" },
        ],
      }),
    ).toContain("ask an Owner of teams Payments and SRE (via System Checkout).");
  });

  it("falls back to a member of a team that holds the needed role", () => {
    expect(
      describeMissingAccess({
        subject: "this check",
        action: "edit",
        teams: [{ teamName: "SRE", role: "editor" }],
      }),
    ).toBe(
      "You can view this check but not edit it (needs the Editor role): ask a member of team SRE, or an administrator.",
    );
  });

  it("points at an administrator when no team is visible or none can do it", () => {
    expect(
      describeMissingAccess({ subject: "this SLO", action: "edit", teams: [] }),
    ).toContain("ask an administrator.");
    expect(
      describeMissingAccess({
        subject: "this SLO",
        action: "operate",
        teams: [{ teamName: "Readers", role: "viewer" }],
      }),
    ).toBe(
      "You can view this SLO but not act on it (needs the Responder role): ask an administrator.",
    );
  });

  it("explains a share restriction and a no-access case", () => {
    expect(
      describeMissingAccess({
        subject: "this system",
        action: "share",
        teams: [{ teamName: "SRE", role: "editor" }],
      }),
    ).toContain("but not share it (needs the Owner role)");
    expect(
      describeMissingAccess({
        subject: "this page",
        canView: false,
        action: "edit",
        teams: [],
      }),
    ).toBe("You do not have access to this page: ask an administrator.");
  });
});

describe("collectAccessTeams", () => {
  it("merges direct and inherited teams, tagging the system", () => {
    expect(
      collectAccessTeams({
        direct: [{ teamName: "A", relation: "viewer" }],
        inherited: [
          { teamName: "B", role: "owner", parentName: "Checkout" },
        ],
      }),
    ).toEqual([
      { teamName: "A", role: "viewer" },
      { teamName: "B", role: "owner", via: "System Checkout" },
    ]);
  });
});
