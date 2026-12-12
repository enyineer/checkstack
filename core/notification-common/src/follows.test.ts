import { describe, expect, it } from "bun:test";
import { fillLinkTemplate, linkTemplateOf } from "./targets";
import {
  FOLLOW_EVERYTHING,
  createAlertTypeFactory,
  decideFollow,
  followButtonStatus,
  followClosure,
  refKey,
  type FollowGraph,
  type FollowRef,
  type FollowSetting,
} from "./follows";
import { defineNotificationTarget } from "./targets";

const sys = (k: string): FollowRef => ({ targetTypeId: "catalog.system", resourceKey: k });
const grp = (k: string): FollowRef => ({ targetTypeId: "catalog.group", resourceKey: k });
const inc = (k: string): FollowRef => ({ targetTypeId: "incident.incident", resourceKey: k });

// incident i1 affects systems a and b; both are in group g.
const edges = new Map<string, FollowRef[]>([
  [refKey(inc("i1")), [sys("a"), sys("b")]],
  [refKey(sys("a")), [grp("g")]],
  [refKey(sys("b")), [grp("g")]],
]);
const graph: FollowGraph = { parentsOf: (ref) => edges.get(refKey(ref)) ?? [] };

const follow = (over: Partial<FollowSetting> = {}): FollowSetting => ({
  mode: "follow",
  alertTypeIds: null,
  minImportance: "info",
  ...over,
});

function decide(settings: Array<[FollowRef, FollowSetting]>, importance?: "info" | "warning" | "critical") {
  const byKey = new Map(settings.map(([ref, s]) => [refKey(ref), s]));
  return decideFollow({
    subject: inc("i1"),
    graph,
    settingOf: (ref) => byKey.get(refKey(ref)),
    alertTypeId: "incident.incidents",
    importance,
  });
}

describe("decideFollow", () => {
  it("delivers through a followed group", () => {
    expect(decide([[grp("g"), follow()]])).toEqual({ result: "deliver", at: grp("g") });
  });

  it("delivers to followers of everything", () => {
    expect(decide([[FOLLOW_EVERYTHING, follow()]]).result).toBe("deliver");
  });

  it("a mute on one affected system does not hide the other path", () => {
    const out = decide([
      [grp("g"), follow()],
      [sys("a"), follow({ mode: "mute" })],
    ]);
    expect(out.result).toBe("deliver");
  });

  it("mutes on every path block the group follow", () => {
    const out = decide([
      [grp("g"), follow()],
      [sys("a"), follow({ mode: "mute" })],
      [sys("b"), follow({ mode: "mute" })],
    ]);
    expect(out.result).toBe("blocked");
  });

  it("ignores settings that do not cover the alert type", () => {
    const out = decide([
      [grp("g"), follow()],
      [sys("a"), follow({ mode: "mute", alertTypeIds: ["maintenance.maintenance"] })],
      [sys("b"), follow({ mode: "mute", alertTypeIds: ["maintenance.maintenance"] })],
    ]);
    expect(out.result).toBe("deliver");
  });

  it("applies the nearest importance floor", () => {
    const settings: Array<[FollowRef, FollowSetting]> = [
      [grp("g"), follow()],
      [sys("a"), follow({ minImportance: "critical" })],
      [sys("b"), follow({ minImportance: "critical" })],
    ];
    expect(decide(settings, "warning").result).toBe("blocked");
    expect(decide(settings, "critical").result).toBe("deliver");
    expect(decide(settings).result).toBe("deliver");
  });

  it("returns none when nothing covers the subject", () => {
    expect(decide([]).result).toBe("none");
  });

  it("survives a cycle in the parent graph", () => {
    const cyclic: FollowGraph = {
      parentsOf: (ref) => (ref.resourceKey === "x" ? [sys("y")] : [sys("x")]),
    };
    const out = decideFollow({
      subject: sys("x"),
      graph: cyclic,
      settingOf: () => undefined,
      alertTypeId: "t",
    });
    expect(out.result).toBe("none");
  });
});

describe("followClosure", () => {
  it("collects ancestors and everything", () => {
    const keys = followClosure({ subjects: [inc("i1")], graph }).map(refKey);
    expect(keys).toContain(refKey(grp("g")));
    expect(keys).toContain(refKey(FOLLOW_EVERYTHING));
    expect(keys).toHaveLength(5);
  });
});

describe("followButtonStatus with a partial mute", () => {
  it("is inherited while other alert types still arrive through a parent, muted when none do", () => {
    const via = { targetTypeId: "catalog.group", resourceKey: "g1", label: "Prod" };
    const ref = { targetTypeId: "catalog.system", resourceKey: "s1" };
    const direct = { mode: "mute" as const, alertTypeIds: ["a"], minImportance: "info" as const };
    expect(
      followButtonStatus({
        state: {
          ...ref,
          direct,
          alertTypes: [
            { alertTypeId: "a", state: "muted" },
            { alertTypeId: "b", state: "following", via },
          ],
        },
      }),
    ).toEqual({ kind: "inherited", via });
    expect(
      followButtonStatus({
        state: { ...ref, direct, alertTypes: [{ alertTypeId: "a", state: "muted" }] },
      }).kind,
    ).toBe("muted");
  });
});

describe("followButtonStatus", () => {
  it("prefers the direct setting, then an inherited follow", () => {
    const base = { targetTypeId: "catalog.system", resourceKey: "a" };
    expect(followButtonStatus({ state: { ...base, direct: follow(), alertTypes: [] } }).kind).toBe("following");
    const via = { ...grp("g"), label: "Payments" };
    expect(
      followButtonStatus({
        state: { ...base, direct: null, alertTypes: [{ alertTypeId: "t", state: "following", via }] },
      }),
    ).toEqual({ kind: "inherited", via });
    expect(followButtonStatus({ state: { ...base, direct: null, alertTypes: [] } }).kind).toBe("off");
  });
});

describe("defineAlertType", () => {
  const meta = { pluginId: "incident" };
  const systemTarget = defineNotificationTarget({
    pluginMetadata: { pluginId: "catalog" },
    localId: "system",
    resourceKind: "system",
    keyOf: (s: { id: string }) => s.id,
    labelOf: (s) => s.id,
  });
  const groupTarget = defineNotificationTarget({
    pluginMetadata: { pluginId: "catalog" },
    localId: "group",
    resourceKind: "group",
    keyOf: (s: { id: string }) => s.id,
    labelOf: (s) => s.id,
  });
  const { defineAlertType } = createAlertTypeFactory(meta);
  const alert = defineAlertType({
    localId: "incidents",
    display: { title: "Incidents", description: "d" },
    about: [systemTarget],
  });

  it("namespaces the id and builds typed subjects", () => {
    expect(alert.alertTypeId).toBe("incident.incidents");
    expect(alert.about(systemTarget, "a", { parents: [grp("g")] })).toEqual({
      targetTypeId: "catalog.system",
      resourceKey: "a",
      parents: [grp("g")],
    });
  });

  it("rejects a target the alert type is not about (compile time)", () => {
    // @ts-expect-error groupTarget is not in the alert type's `about` list
    alert.about(groupTarget, "g");
  });
});

describe("target links", () => {
  it("stores linkOf as a template and fills it with an encoded key", () => {
    const template = linkTemplateOf((id) => `/systems/${encodeURIComponent(id)}?tab=x`);
    expect(template).toBe("/systems/{resourceKey}?tab=x");
    expect(fillLinkTemplate({ template: template ?? "", resourceKey: "a b/c" })).toBe(
      "/systems/a%20b%2Fc?tab=x",
    );
    expect(linkTemplateOf(undefined)).toBeUndefined();
    expect(linkTemplateOf(() => "/slo")).toBe("/slo");
  });
});
