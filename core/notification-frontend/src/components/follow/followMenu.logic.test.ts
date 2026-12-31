import { describe, expect, it } from "bun:test";
import type { FollowSetting } from "@checkstack/notification-common";
import {
  alertTypeReason,
  followButtonLabel,
  followMenuAction,
  followMenuTitle,
  followStatusLine,
  showsFollowSettings,
  toggleAlertType,
  withImportance,
  type AlertTypeEntry,
  type FollowMenuStatus,
  type FollowScope,
  type NamedAlertType,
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

  it("keeps the environments of the follow", () => {
    const narrowed: FollowSetting = {
      ...follow([MNT]),
      environmentIds: ["production"],
      includeUnscoped: false,
    };
    expect(
      toggleAlertType({ direct: narrowed, entry: here("off"), on: true, applicable }),
    ).toEqual({ kind: "set", setting: { ...narrowed, alertTypeIds: null } });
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

const one = { kind: "one" as const, label: "checkout-api" };
const incidents = { kind: "all" as const, things: "incidents" };
const everything = { kind: "everything" as const };
const scopes: FollowScope[] = [one, incidents, everything];
const kinds = ["following", "inherited", "muted", "off"] as const;
const named = (entry: AlertTypeEntry, title: string): NamedAlertType => ({ ...entry, title });
const viaAll = (state: AlertTypeEntry["state"]): AlertTypeEntry => ({
  alertTypeId: INC,
  state,
  via: { targetTypeId: "notification.everything", resourceKey: "*", label: "Everything" },
});

describe("followButtonLabel", () => {
  it("says what the page is about in every state, never why", () => {
    for (const scope of scopes) {
      for (const kind of kinds) {
        const label = followButtonLabel({ kind, scope });
        expect(label).not.toMatch(/everything|\bvia\b/i);
        expect(label).toMatch(/^(Follow|Following|Muted)( incidents)?$/);
      }
    }
  });

  it("names the alerts only on a list page", () => {
    expect(followButtonLabel({ kind: "inherited", scope: one })).toBe("Following");
    expect(followButtonLabel({ kind: "off", scope: incidents })).toBe("Follow incidents");
    expect(followButtonLabel({ kind: "following", scope: incidents })).toBe("Following incidents");
  });
});

describe("followMenuTitle", () => {
  it("is the thing, or all of its kind", () => {
    expect(scopes.map((scope) => followMenuTitle({ scope }))).toEqual([
      "checkout-api",
      "All incidents",
      "Everything",
    ]);
  });
});

describe("followMenuAction", () => {
  const via = { kind: "inherited" as const, via: { label: "Production" } };
  it("offers exactly one action for each state", () => {
    const action = (status: FollowMenuStatus, direct: FollowSetting | null) =>
      followMenuAction({ status, direct, scope: one }).kind;
    expect(action({ kind: "off" }, null)).toBe("follow");
    expect(action({ kind: "following" }, follow(null))).toBe("unfollow");
    expect(action(via, null)).toBe("mute");
    expect(action(via, mute([INC]))).toBe("unmute");
    expect(action({ kind: "muted" }, mute(null))).toBe("unmute");
    expect(followMenuAction({ status: via, direct: null, scope: everything }).kind).toBe("follow");
  });

  it("offers Follow on a list page although other alerts are followed", () => {
    expect(
      followMenuAction({ status: { kind: "off" }, direct: follow([MNT]), scope: incidents }).kind,
    ).toBe("follow");
  });

  it("names what a mute turns off", () => {
    expect(followMenuAction({ status: via, direct: null, scope: one }).hint).toBe(
      "Turns off every alert about checkout-api.",
    );
  });
});

describe("followStatusLine", () => {
  const line = ({
    via,
    direct = null,
    alertTypes,
  }: {
    via: string;
    direct?: FollowSetting | null;
    alertTypes: NamedAlertType[];
  }) =>
    followStatusLine({
      status: { kind: "inherited", via: { label: via } },
      direct,
      scope: one,
      alertTypes,
    });

  it("says why alerts arrive", () => {
    const group = [named(viaGroup("following"), "Incidents")];
    expect(line({ via: "Production", alertTypes: group })).toBe(
      "You follow Production, so this one is included.",
    );
    expect(line({ via: "Production", direct: mute([MNT]), alertTypes: group })).toBe(
      "You get the checked alerts because you follow Production.",
    );
  });

  it("only says \"everything\" when that is what is followed", () => {
    const inc = named(viaAll("following"), "Incidents");
    const other = named({ alertTypeId: MNT, state: "off" }, "Maintenance");
    expect(line({ via: "Everything", alertTypes: [inc] })).toBe(
      'You follow "Incidents" everywhere, so this one is included.',
    );
    expect(line({ via: "Everything", alertTypes: [inc, { ...inc, alertTypeId: MNT }] })).toBe(
      "You follow everything, so this one is included.",
    );
    expect(line({ via: "Everything", alertTypes: [inc, other] })).toBe(
      "You get the checked alerts because you follow them everywhere.",
    );
  });

  it("speaks about all incidents on the incidents page", () => {
    const say = (kind: "following" | "off") =>
      followStatusLine({ status: { kind }, direct: null, scope: incidents });
    expect(say("following")).toBe("You get alerts about all incidents you can see.");
    expect(say("off")).toBe("You only get alerts about the incidents you follow one by one.");
  });
});

describe("alertTypeReason", () => {
  it("explains a row only when the first line does not", () => {
    const entry = named(viaGroup("following"), "Incidents");
    const reason = (status: FollowMenuStatus, e = entry) =>
      alertTypeReason({ entry: e, status, alertTypes: [e] });
    expect(reason({ kind: "inherited", via: { label: "Production" } })).toBeUndefined();
    expect(reason({ kind: "following" })).toBe("On because you follow Production");
    expect(reason({ kind: "following" }, named(viaGroup("muted"), "Incidents"))).toBe(
      "Off because you muted Production",
    );
    expect(reason({ kind: "off" }, named(here("off"), "Incidents"))).toBeUndefined();
  });
});

describe("showsFollowSettings", () => {
  it("hides settings of a wider follow on a list page", () => {
    const shows = (direct: FollowSetting | null, scope: FollowScope = incidents) =>
      showsFollowSettings({ scope, direct, alertTypeId: INC });
    expect(shows(follow([INC]))).toBe(true);
    expect(shows(follow([INC, MNT]))).toBe(false);
    expect(shows(follow(null))).toBe(false);
    expect(shows(follow(null), one)).toBe(true);
    expect(shows(mute(null), one)).toBe(false);
  });
});
