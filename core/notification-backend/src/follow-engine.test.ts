import { describe, expect, it } from "bun:test";
import { refKey, type FollowGraph, type FollowRef } from "@checkstack/notification-common";
import {
  filterFollowRecipientsByReadAccess,
  invalidAlertTypeIds,
  summarizeAlertTypes,
} from "./follow-engine";
import type { NotificationResourceAccessResolver } from "./resource-access";

const sys = (k: string): FollowRef => ({ targetTypeId: "catalog.system", resourceKey: k });
const inc = (k: string): FollowRef => ({ targetTypeId: "incident.incident", resourceKey: k });
const sat = (k: string): FollowRef => ({ targetTypeId: "satellite.satellite", resourceKey: k });

const incidents = {
  alertTypeId: "incident.incidents",
  ownerPlugin: "incident",
  localId: "incidents",
  title: "Incidents",
  description: "",
  aboutTargetTypeIds: ["incident.incident"],
};
const targets = [
  { targetTypeId: "incident.incident", parentTargetTypeId: "catalog.system" },
  { targetTypeId: "catalog.system", parentTargetTypeId: "catalog.group" },
  { targetTypeId: "catalog.group", parentTargetTypeId: null },
];

describe("summarizeAlertTypes", () => {
  it("is followable on the about targets, their ancestors and everything", () => {
    const [summary] = summarizeAlertTypes({ alertTypes: [incidents], targets });
    expect(summary?.followableOn.toSorted()).toEqual(
      ["catalog.group", "catalog.system", "incident.incident", "notification.everything"].toSorted(),
    );
  });
});

describe("invalidAlertTypeIds", () => {
  const summaries = summarizeAlertTypes({ alertTypes: [incidents], targets });
  it("accepts all (null) and followable types", () => {
    expect(invalidAlertTypeIds({ alertTypeIds: null, targetTypeId: "catalog.group", summaries })).toEqual([]);
    expect(
      invalidAlertTypeIds({ alertTypeIds: ["incident.incidents"], targetTypeId: "catalog.group", summaries }),
    ).toEqual([]);
  });
  it("rejects unknown types and types not followable on the target", () => {
    expect(
      invalidAlertTypeIds({
        alertTypeIds: ["incident.incidents", "nope.x"],
        targetTypeId: "satellite.satellite",
        summaries,
      }),
    ).toEqual(["incident.incidents", "nope.x"]);
  });
});

describe("filterFollowRecipientsByReadAccess", () => {
  // incident i1 belongs to systems a (readable by alice) and b (nobody).
  const edges = new Map<string, FollowRef[]>([[refKey(inc("i1")), [sys("a"), sys("b")]]]);
  const graph: FollowGraph = { parentsOf: (ref) => edges.get(refKey(ref)) ?? [] };
  const resolver: NotificationResourceAccessResolver = {
    targetTypeIds: ["catalog.system"],
    filterReadable: async ({ principals, resourceKeys }) =>
      new Map(
        principals.map((p) => [
          p.userId,
          new Set(p.userId === "alice" ? resourceKeys.filter((k) => k === "a") : []),
        ]),
      ),
  };
  const resolverFor = (t: string) => (t === "catalog.system" ? resolver : undefined);

  it("judges an ungoverned subject by its governed parents", async () => {
    const out = await filterFollowRecipientsByReadAccess({
      recipients: new Map([
        ["alice", [inc("i1")]],
        ["bob", [inc("i1")]],
      ]),
      graph,
      resolverFor,
      onError: () => {},
    });
    expect(out).toEqual(["alice"]);
  });

  it("lets everyone read a subject with no governed resource above it", async () => {
    const out = await filterFollowRecipientsByReadAccess({
      recipients: new Map([["bob", [sat("s1")]]]),
      graph,
      resolverFor,
      onError: () => {},
    });
    expect(out).toEqual(["bob"]);
  });

  it("fails closed when the resolver throws", async () => {
    const errors: unknown[] = [];
    const out = await filterFollowRecipientsByReadAccess({
      recipients: new Map([["alice", [sys("a")]]]),
      graph,
      resolverFor: () => ({
        targetTypeIds: ["catalog.system"],
        filterReadable: async () => {
          throw new Error("boom");
        },
      }),
      onError: (e) => errors.push(e),
    });
    expect(out).toEqual([]);
    expect(errors).toHaveLength(1);
  });
});
