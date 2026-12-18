import { principalKey, type NotificationResourceAccessResolver } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import {
  FOLLOW_EVERYTHING,
  refKey,
  type FollowGraph,
  type FollowRef,
} from "@checkstack/notification-common";
import {
  filterFollowRecipientsByReadAccess,
  filterTeamRecipientsByReadAccess,
  filterByAlertTypeRules,
  invalidAlertTypeIds,
  summarizeAlertTypes,
} from "./follow-engine";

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
          principalKey(p),
          new Set(principalKey(p) === "alice" ? resourceKeys.filter((k) => k === "a") : []),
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

/**
 * Team channel leak matrix (rlac.md behavioural rule): a team receives a
 * notification only when the TEAM may read what it is about. The team side is
 * answered by the resolver as the team (auth `filterTeamReadable`: grants,
 * inherited links, public objects), never through a member.
 */
describe("team channel read matrix", () => {
  // t_grant holds a grant on system a (direct or inherited from its group:
  // auth resolves both into the team's read set); t_none holds none.
  const teamReadable: Record<string, string[]> = { t_grant: ["a"], t_public: ["pub"] };
  const edges = new Map<string, FollowRef[]>([[refKey(inc("i1")), [sys("a")]]]);
  const graph: FollowGraph = { parentsOf: (ref) => edges.get(refKey(ref)) ?? [] };
  const resolver: NotificationResourceAccessResolver = {
    targetTypeIds: ["catalog.system"],
    filterReadable: async ({ principals, resourceKeys }) =>
      new Map(
        principals.map((p) => [
          principalKey(p),
          new Set(
            p.kind === "team"
              ? resourceKeys.filter((k) => teamReadable[p.teamId]?.includes(k))
              : resourceKeys,
          ),
        ]),
      ),
  };
  const resolverFor = (t: string) => (t === "catalog.system" ? resolver : undefined);
  const run = (teamId: string, subject: FollowRef) =>
    filterTeamRecipientsByReadAccess({
      recipients: new Map([[teamId, [subject]]]),
      graph,
      resolverFor,
      onError: () => {},
    });

  it("team grant (direct or inherited from a group): delivers", async () => {
    expect(await run("t_grant", sys("a"))).toEqual(["t_grant"]);
  });
  it("governed parent: an incident on a readable system delivers", async () => {
    expect(await run("t_grant", inc("i1"))).toEqual(["t_grant"]);
  });
  it("public object: delivers", async () => {
    expect(await run("t_public", sys("pub"))).toEqual(["t_public"]);
  });
  it("no grant (or a grant revoked after following): denied at send", async () => {
    expect(await run("t_none", sys("a"))).toEqual([]);
    expect(await run("t_none", inc("i1"))).toEqual([]);
  });
  it("resolver throws: denied", async () => {
    const out = await filterTeamRecipientsByReadAccess({
      recipients: new Map([["t_grant", [sys("a")]]]),
      graph,
      resolverFor: () => ({
        targetTypeIds: ["catalog.system"],
        filterReadable: async () => {
          throw new Error("boom");
        },
      }),
      onError: () => {},
    });
    expect(out).toEqual([]);
  });
  it("no resolver and no governed parent: denied for a team, allowed for a user", async () => {
    expect(await run("t_grant", sat("s1"))).toEqual([]);
    expect(
      await filterFollowRecipientsByReadAccess({
        recipients: new Map([["alice", [sat("s1")]]]),
        graph,
        resolverFor,
        onError: () => {},
      }),
    ).toEqual(["alice"]);
  });
  it("following everything: denied for a team (nothing vouches for it)", async () => {
    const out = await filterTeamRecipientsByReadAccess({
      recipients: new Map([["t_grant", [FOLLOW_EVERYTHING]]]),
      graph,
      resolverFor,
      onError: () => {},
    });
    expect(out).toEqual([]);
  });
});

describe("filterByAlertTypeRules (rule-gated kinds such as anomalies)", () => {
  const holders: Record<string, string[]> = { "anomaly.anomaly.read": ["t_vouched", "alice"] };
  const holdersOf = async ({ ids, ruleId }: { ids: string[]; ruleId: string }) =>
    ids.filter((id) => holders[ruleId]?.includes(id));

  it("no rules: unchanged", async () => {
    expect(
      await filterByAlertTypeRules({ ids: ["x"], readRuleIds: [], holdersOf, onError: () => {} }),
    ).toEqual(["x"]);
  });
  it("keeps only holders (for a team: a current manager holds the rule)", async () => {
    expect(
      await filterByAlertTypeRules({
        ids: ["t_vouched", "t_nomanager", "alice", "bob"],
        readRuleIds: ["anomaly.anomaly.read"],
        holdersOf,
        onError: () => {},
      }),
    ).toEqual(["t_vouched", "alice"]);
  });
  it("fails closed on error", async () => {
    expect(
      await filterByAlertTypeRules({
        ids: ["alice"],
        readRuleIds: ["anomaly.anomaly.read"],
        holdersOf: async () => {
          throw new Error("down");
        },
        onError: () => {},
      }),
    ).toEqual([]);
  });
});
