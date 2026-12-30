import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { defineAccessRule, testPluginMetadata } from "@checkstack/common";
import { SPANNING_SYSTEMS_SHOWN, type TriageIssueDraft } from "@checkstack/triage-common";
import type { TriageAckStore } from "./ack-store";
import { capForKind, computeSystemIssues, type StoredAck, type StoredSnooze } from "./aggregate";
import { resolution, testKind, testScope } from "./kinds.test-utils";
import { createTriageRegistry } from "./registry";
import { createTriageService } from "./service";
import { SPANNING_OUTSIDE_SCOPE_MAX } from "./spanning-issues";

const NOW = new Date("2026-12-07T12:00:00Z");
const meta = testPluginMetadata({ pluginId: "test" });
const rule = defineAccessRule({ plugin: meta, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "i" });
const viewer: AuthUser = { type: "user", id: "u1", accessRules: ["triage.issues.read", "test.incident.read"] };

const incident = (over: Partial<TriageIssueDraft> & { systemId: string }): TriageIssueDraft => ({
  dedupeKey: "inc-1",
  severity: "critical",
  status: "down",
  title: "Payments are down",
  reference: "INC-1",
  severityLabel: "Critical",
  since: "2026-12-07T11:00:00Z",
  updatedAt: "2026-12-07T11:30:00Z",
  ...over,
});
const check = (over: Partial<TriageIssueDraft> & { systemId: string }): TriageIssueDraft => ({
  dedupeKey: "c1",
  severity: "error",
  title: "HTTP check",
  ...over,
});

function setup({
  incidents,
  checks = [],
  readable,
  acks = {},
  snoozes = {},
  mine = ["s1", "s2"],
}: {
  incidents: TriageIssueDraft[];
  checks?: TriageIssueDraft[];
  readable: string[];
  acks?: Record<string, StoredAck>;
  snoozes?: Record<string, StoredSnooze>;
  mine?: string[];
}) {
  const registry = createTriageRegistry();
  registry.addSource({ source: { id: "test.incidents", label: "Incidents", kinds: [testKind("incident")], accessRule: rule, readAll: async () => incidents }, owner: meta });
  registry.addSource({ source: { id: "test.checks", label: "Checks", kinds: [testKind("check")], accessRule: rule, readAll: async () => checks }, owner: meta });
  registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution(mine), defaultCandidate: true }), owner: meta });
  registry.setDirectory({ directory: {
    describeSystems: async ({ systemIds }) => systemIds.map((id) => ({ id, name: `name-${id}`, href: null, ownerTeam: null })),
    listReadableSystemIds: async () => readable,
  }, owner: meta });
  const store: TriageAckStore = {
    listAcks: async () => new Map(Object.entries(acks)),
    upsertAck: async () => { throw new Error("unused"); },
    deleteAcks: async () => {},
    deleteJudgedAcks: async () => {},
    listSnoozes: async () => new Map(Object.entries(snoozes)),
    upsertSnooze: async () => {},
    deleteSnooze: async () => {},
    deleteExpiredSnoozes: async () => {},
    deleteForUser: async () => {},
    deleteForSystem: async () => {},
    deleteStaleSnoozes: async () => 0,
  };
  const service = createTriageService({
    registry,
    cache: { read: ({ load }) => load(), evict: async () => {} },
    store,
    resolver: { accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) => (hasGlobalAccess ? systemIds : []) },
    emitChanged: () => {},
    logger: { warn: () => {} },
    now: () => NOW,
  });
  return (input: Parameters<typeof service.getIssues>[0]["input"] = { scope: "test.teams" }) =>
    service.getIssues({ principal: viewer, input });
}

const FINGERPRINT = "test.incidents:critical";
const ack = (name: string, at: string): StoredAck => ({ byUserId: name, byName: name, at, note: null, fingerprint: FINGERPRINT });

describe("getIssues.spanningIssues", () => {
  it("lists an incident once, however many systems it affects, and links the systems to it", async () => {
    const systems = ["s1", "s2", "s3", "s4", "s5"];
    const out = await setup({ incidents: systems.map((systemId) => incident({ systemId })), readable: systems })();
    expect(out.spanningIssues).toHaveLength(1);
    expect(out.spanningIssues[0]).toMatchObject({
      id: "test.incidents:inc-1",
      severity: "critical",
      severityLabel: "Critical",
      status: "down",
      reference: "INC-1",
      systemCount: 5,
      inScope: true,
      updatedAt: "2026-12-07T11:30:00Z",
      actionLabel: "Open incident",
      acknowledgement: null,
    });
    // The person's own systems are named first.
    expect(out.spanningIssues[0]?.systems.map((system) => system.id)).toEqual(["s1", "s2", "s3"]);
    expect(out.spanningIssues[0]?.systems).toHaveLength(SPANNING_SYSTEMS_SHOWN);
    expect(out.groups[0]?.issues[0]?.spanningId).toBe("test.incidents:inc-1");
  });

  it("shows an urgent incident outside the scope, never a minor one, and does not count its systems again", async () => {
    const out = await setup({
      incidents: [
        incident({ systemId: "s8" }),
        incident({ systemId: "s9", dedupeKey: "inc-2", severity: "info", status: undefined }),
      ],
      checks: [check({ systemId: "s7" })],
      readable: ["s1", "s7", "s8", "s9"],
    })();
    expect(out.spanningIssues.map((issue) => [issue.id, issue.inScope])).toEqual([["test.incidents:inc-1", false]]);
    expect(out.outsideScope).toEqual({ down: 1, degraded: 0 });
  });

  it("never names a system, or shows an incident, the caller cannot read", async () => {
    const read = setup({
      incidents: [incident({ systemId: "s1" }), incident({ systemId: "secret" }), incident({ systemId: "secret", dedupeKey: "inc-2" })],
      readable: ["s1"],
    });
    const out = await read();
    expect(out.spanningIssues.map((issue) => issue.id)).toEqual(["test.incidents:inc-1"]);
    expect(out.spanningIssues[0]).toMatchObject({ systemCount: 1, systems: [{ id: "s1", name: "name-s1" }] });
  });

  it("is handled only once every affected system is, and hidden once every one is snoozed", async () => {
    const incidents = [incident({ systemId: "s1" }), incident({ systemId: "s2" })];
    const readable = ["s1", "s2"];
    const one = await setup({ incidents, readable, acks: { s1: ack("Alex", "2026-12-07T11:10:00Z") } })();
    expect(one.spanningIssues[0]?.acknowledgement).toBeNull();
    const both = await setup({ incidents, readable, acks: { s1: ack("Alex", "2026-12-07T11:10:00Z"), s2: ack("Bo", "2026-12-07T11:20:00Z") } })();
    expect(both.spanningIssues[0]?.acknowledgement?.byName).toBe("Bo");
    const snooze = { until: "2026-12-07T14:00:00Z", fingerprint: FINGERPRINT };
    const hidden = await setup({ incidents, readable, snoozes: { s1: snooze, s2: snooze } })();
    expect(hidden.spanningIssues).toEqual([]);
  });

  it("lists at most a few from outside, and none for a read of specific systems", async () => {
    const many = Array.from({ length: SPANNING_OUTSIDE_SCOPE_MAX + 3 }, (_, index) =>
      incident({ systemId: `out-${index}`, dedupeKey: `inc-${index}` }),
    );
    const read = setup({ incidents: many, readable: many.map((draft) => draft.systemId) });
    expect((await read()).spanningIssues).toHaveLength(SPANNING_OUTSIDE_SCOPE_MAX);
    expect((await read({ systemIds: ["out-0"] })).spanningIssues).toEqual([]);
  });
});

describe("only some kinds may say Down", () => {
  it("reads any other kind as Degraded at worst", () => {
    expect(capForKind({ kind: testKind("slo"), severity: "critical", status: "down" })).toEqual({ severity: "warn", status: "degraded" });
    expect(capForKind({ kind: testKind("slo"), severity: "info", status: null })).toEqual({ severity: "info", status: null });
    expect(capForKind({ kind: testKind("check"), severity: "error", status: "down" })).toEqual({ severity: "error", status: "down" });
  });

  it("a system whose only issue is a missed SLO is never Down", () => {
    const issues = computeSystemIssues({
      sources: [{ sourceId: "slo", kinds: [testKind("slo")], drafts: [check({ systemId: "a", status: "down" })] }],
    }).get("a");
    expect(issues).toMatchObject([{ severity: "warn", status: "degraded" }]);
  });
});
