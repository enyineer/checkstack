import { describe, expect, it } from "bun:test";
import type { FollowSetting } from "@checkstack/notification-common";
import {
  followButtonLabel,
  followMenuAction,
  followStatusLine,
  toggleAlertType,
  withImportance,
  type AlertTypeEntry,
} from "./followMenu.logic";

const INC = "incident.incidents";
const MNT = "maintenance.maintenance";
const applicable = [INC, MNT];
const here = (state: AlertTypeEntry["state"]): AlertTypeEntry => ({ alertTypeId: INC, state });
const viaGroup = (state: AlertTypeEntry["state"]): AlertTypeEntry => ({
  alertTypeId: INC,
  state,
  via: { targetTypeId: "catalog.group", resourceKey: "g1", label: "Production" },
});
const follow = (ids: string[] | null): FollowSetting => ({
  mode: "follow",
  alertTypeIds: ids,
  minImportance: "warning",
});
const mute = (ids: string[] | null): FollowSetting => ({ mode: "mute", alertTypeIds: ids, minImportance: "info" });

describe("toggleAlertType: on", () => {
  it("starts a follow with one alert type", () => {
    expect(toggleAlertType({ direct: null, entry: here("off"), on: true, applicable })).toEqual({
      kind: "set",
      setting: { mode: "follow", alertTypeIds: [INC], minImportance: "info" },
    });
  });

  it("collapses a full list back to all (so new alert types are included)", () => {
    expect(
      toggleAlertType({ direct: follow([MNT]), entry: here("off"), on: true, applicable }),
    ).toEqual({ kind: "set", setting: follow(null) });
  });

  it("lifts it from a mute; a mute of nothing else becomes a follow", () => {
    expect(toggleAlertType({ direct: mute([INC]), entry: here("muted"), on: true, applicable })).toEqual({
      kind: "set",
      setting: { mode: "follow", alertTypeIds: [INC], minImportance: "info" },
    });
    expect(toggleAlertType({ direct: mute(null), entry: here("muted"), on: true, applicable })).toEqual({
      kind: "set",
      setting: mute([MNT]),
    });
  });

  it("follows here to override a mute on a parent", () => {
    expect(toggleAlertType({ direct: null, entry: viaGroup("muted"), on: true, applicable })).toEqual({
      kind: "set",
      setting: { mode: "follow", alertTypeIds: [INC], minImportance: "info" },
    });
  });

  it("is locked when a mute here of other alert types sits under a parent's mute", () => {
    expect(
      toggleAlertType({ direct: mute([MNT]), entry: viaGroup("muted"), on: true, applicable }).kind,
    ).toBe("locked");
  });
});

describe("toggleAlertType: off", () => {
  it("drops it from the follow, expanding all into a list", () => {
    expect(toggleAlertType({ direct: follow(null), entry: here("following"), on: false, applicable })).toEqual({
      kind: "set",
      setting: follow([MNT]),
    });
  });

  it("removes the follow when nothing is left", () => {
    expect(toggleAlertType({ direct: follow([INC]), entry: here("following"), on: false, applicable })).toEqual({
      kind: "set",
      setting: null,
    });
  });

  it("mutes it here when it is on through a parent", () => {
    expect(toggleAlertType({ direct: null, entry: viaGroup("following"), on: false, applicable })).toEqual({
      kind: "set",
      setting: mute([INC]),
    });
    expect(
      toggleAlertType({ direct: mute([MNT]), entry: viaGroup("following"), on: false, applicable }),
    ).toEqual({ kind: "set", setting: mute(null) });
  });

  it("is locked when a follow of other alert types cannot also mute it", () => {
    const result = toggleAlertType({ direct: follow([MNT]), entry: viaGroup("following"), on: false, applicable });
    expect(result.kind).toBe("locked");
  });
});

describe("withImportance", () => {
  it("keeps the chosen alert types", () => {
    expect(withImportance({ direct: follow(["a"]), minImportance: "critical" })).toEqual({
      mode: "follow",
      alertTypeIds: ["a"],
      minImportance: "critical",
    });
  });
});

describe("followButtonLabel", () => {
  it("names the alert type on list pages and the parent when inherited", () => {
    expect(followButtonLabel({ kind: "off", alertTypeTitle: "Incidents" })).toBe("Follow incidents");
    expect(followButtonLabel({ kind: "inherited", viaLabel: "Production" })).toBe("Following via Production");
  });

  it("never writes \"via Everything\" for the instance-wide follow", () => {
    expect(followButtonLabel({ kind: "inherited", viaLabel: "Everything" })).toBe("Following everything");
  });
});

describe("followMenuAction and followStatusLine", () => {
  const via = { kind: "inherited" as const, via: { label: "Production" } };
  it("offers exactly one action for each state", () => {
    const action = (status: Parameters<typeof followMenuAction>[0]["status"], direct: FollowSetting | null) =>
      followMenuAction({ status, direct, isEverything: false }).kind;
    expect(action({ kind: "off" }, null)).toBe("follow");
    expect(action({ kind: "following" }, follow(null))).toBe("unfollow");
    expect(action(via, null)).toBe("mute");
    expect(action(via, mute([INC]))).toBe("unmute");
    expect(action({ kind: "muted" }, mute(null))).toBe("unmute");
    expect(followMenuAction({ status: via, direct: null, isEverything: true }).kind).toBe("follow");
  });

  it("says why alerts arrive", () => {
    expect(followStatusLine({ status: via, direct: null })).toBe(
      "You get these alerts because you follow Production.",
    );
    expect(followStatusLine({ status: via, direct: mute([INC]) })).toBe(
      "You get the checked alerts because you follow Production.",
    );
    expect(followStatusLine({ status: { kind: "off" }, direct: null })).toBe(
      "You get no alerts about this.",
    );
  });
});
