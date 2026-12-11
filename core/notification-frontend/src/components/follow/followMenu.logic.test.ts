import { describe, expect, it } from "bun:test";
import type { FollowSetting } from "@checkstack/notification-common";
import {
  followButtonLabel,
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
});
