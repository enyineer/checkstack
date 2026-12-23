import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { defineAccessRule, testPluginMetadata } from "@checkstack/common";
import type { TriageIssue, TriageIssueDraft } from "@checkstack/triage-common";
import type { TriageAckStore } from "./ack-store";
import { createTriageRegistry } from "./registry";
import { createTriageService, type TriageSourceCache } from "./service";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import type { TriageEarlySignals } from "@checkstack/triage-backend-api";
import { resolution, testKind, testScope } from "./kinds.test-utils";
import {
  countOutsideScope,
  earlySignalSystemIds,
  earlySignalsResult,
} from "./home-counts";

const meta = testPluginMetadata({ pluginId: "test" });
const NOW = new Date("2026-12-07T12:00:00Z");
const hcRule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "healthcheck" }), label: "Status", labelPlural: "Statuses", resource: "status", level: "read", description: "s" });
const anomalyRule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "anomaly" }), label: "Anomaly feed", labelPlural: "Anomaly feeds", resource: "anomaly_feed", level: "read", description: "a" });

const draft = (overrides: Partial<TriageIssueDraft>): TriageIssueDraft => ({
  systemId: "s1",
  dedupeKey: "c1",
  severity: "error",
  title: "Check failing",
  ...overrides,
});

describe("earlySignalSystemIds", () => {
  const drafts = [
    draft({ systemId: "s1" }),
    draft({ systemId: "s1", dedupeKey: "c2" }),
    draft({ systemId: "s2", environmentId: "prod" }),
    draft({ systemId: "s3", environmentId: "dev" }),
    draft({ systemId: "s4" }),
  ];

  it("counts each system once, in scope, readable and in the environment", () => {
    expect(
      earlySignalSystemIds({
        drafts,
        scopeSystemIds: new Set(["s1", "s2", "s3"]),
        readable: new Set(["s1", "s2", "s3", "s4"]),
        environmentId: "prod",
      }),
    ).toEqual(["s1", "s2"]);
  });

  it("never counts a system the caller cannot read", () => {
    expect(
      earlySignalSystemIds({
        drafts,
        scopeSystemIds: null,
        readable: new Set(["s1"]),
        environmentId: null,
      }),
    ).toEqual(["s1"]);
  });

  it("an environment-less signal applies in every environment; no scope means everywhere", () => {
    expect(
      earlySignalSystemIds({ drafts, scopeSystemIds: null, readable: null, environmentId: "dev" }),
    ).toEqual(["s1", "s3", "s4"]);
  });

  it("is null when there is nothing to show or nowhere to link", () => {
    expect(earlySignalsResult({ systemIds: [], href: "/a" })).toBeNull();
    expect(earlySignalsResult({ systemIds: ["s1"], href: null })).toBeNull();
    expect(earlySignalsResult({ systemIds: ["s1", "s2"], href: "/a" })).toEqual({
      systemCount: 2,
      href: "/a",
    });
  });
});

describe("countOutsideScope", () => {
  const issue = (systemId: string, status: TriageIssue["status"], environmentId: string | null = null) =>
    ({ id: `i-${systemId}`, systemId, status, environmentId }) as TriageIssue;

  it("counts down and degraded groups, plus the downstream systems folded under them", () => {
    const issuesBySystem = new Map<string, TriageIssue[]>([
      ["s1", [issue("s1", "down")]],
      ["s2", [issue("s2", "degraded")]],
      ["s3", [issue("s3", "down")]],
      ["s4", [issue("s4", "maintenance")]],
    ]);
    expect(
      countOutsideScope({
        groups: [
          { systemId: "s1", status: "down", downstreamSystemIds: ["s3"] },
          { systemId: "s2", status: "degraded", downstreamSystemIds: [] },
          { systemId: "s4", status: "maintenance", downstreamSystemIds: [] },
        ],
        issuesBySystem,
        environmentId: null,
      }),
    ).toEqual({ down: 2, degraded: 1 });
  });
});

// ─── getIssues end to end: authorization of the two new counts ───────────────

function memoryCache(): TriageSourceCache {
  const store = new Map<string, TriageIssueDraft[]>();
  return {
    async read({ sourceId, load }) {
      const hit = store.get(sourceId);
      if (hit) return hit;
      const value = await load();
      store.set(sourceId, value);
      return value;
    },
    async evict({ sourceId }) {
      store.delete(sourceId);
    },
  };
}

const emptyStore: TriageAckStore = {
  listAcks: async () => new Map(),
  upsertAck: async () => {
    throw new Error("unused");
  },
  deleteAcks: async () => {},
  listSnoozes: async () => new Map(),
  upsertSnooze: async () => {},
  deleteSnooze: async () => {},
  deleteExpiredSnoozes: async () => {},
  deleteForUser: async () => {},
  deleteForSystem: async () => {},
  deleteStaleSnoozes: async () => 0,
};

const grantsResolver = (grants: string[]): SystemAccessResolver => ({
  accessibleSystemIds: async ({ systemIds }) => systemIds.filter((id) => grants.includes(id)),
});

/**
 * "mine" is the My teams scope. s1 (down) is mine; s2 (down), s3 (degraded) are
 * outside it; s4 (down) is outside it AND private (unreadable for the caller).
 */
function setup({
  readable = ["s1", "s2", "s3"] as string[] | null,
  grants = [] as string[],
  early = undefined as TriageEarlySignals | undefined,
} = {}) {
  const registry = createTriageRegistry();
  registry.addSource({ source: {
      sourceId: "test.healthcheck", title: "Test title",
      kinds: [testKind("test.check")],
      accessRule: hcRule,
      readAll: async () => [
        draft({ systemId: "s1" }),
        draft({ systemId: "s2" }),
        draft({ systemId: "s3", severity: "warn" }),
        draft({ systemId: "s4" }),
      ],
    }, owner: meta });
  if (early) {
    registry.addSource({ source: {
        sourceId: "test.anomaly", title: "Test title",
        kinds: [testKind("test.anomaly")],
        accessRule: anomalyRule,
        readAll: async () => [],
        earlySignals: early,
      }, owner: meta });
  }
  registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution(["s1"]), defaultCandidate: true }), owner: meta });
  registry.setDirectory({ directory: {
      describeSystems: async ({ systemIds }) =>
        systemIds.map((id) => ({ id, name: id, href: null, ownerTeam: null })),
      countReadableSystems: async () => 10,
      ...(readable === null ? {} : { listReadableSystemIds: async () => readable }),
    }, owner: meta });
  return createTriageService({
    registry,
    cache: memoryCache(),
    store: emptyStore,
    resolver: grantsResolver(grants),
    emitChanged: () => {},
    logger: { warn: () => {} },
    now: () => NOW,
  });
}

const globalHolder: AuthUser = {
  type: "user",
  id: "admin",
  accessRules: ["triage.issues.read", "healthcheck.status.read", "anomaly.anomaly_feed.read"],
};
// No global rules at all: a team grant on s1 and s3 only.
const teamHolder: AuthUser = { type: "user", id: "member", accessRules: [], teamIds: ["t1"] };
const nobody: AuthUser = { type: "user", id: "nobody", accessRules: [] };

describe("getIssues.outsideScope never counts a system the caller cannot read", () => {
  it("global-rule holder: counts the readable systems outside the scope, not the private one", async () => {
    const service = setup();
    const out = await service.getIssues({ principal: globalHolder, input: { scope: "test.teams" } });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s1"]);
    // s2 down + s3 degraded; s4 (down) is unreadable and must not show up.
    expect(out.outsideScope).toEqual({ down: 1, degraded: 1 });
  });

  it("team-grant holder: only the systems their grants let them read are counted", async () => {
    const service = setup({ readable: ["s1", "s2", "s3"], grants: ["s1", "s3"] });
    const out = await service.getIssues({ principal: teamHolder, input: { scope: "test.teams" } });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s1"]);
    // s2 is readable by the directory but not granted: not counted. s4 neither.
    expect(out.outsideScope).toEqual({ down: 0, degraded: 1 });
  });

  it("a caller with neither the rule nor a grant is refused every system and counts none", async () => {
    const service = setup({ grants: [] });
    const out = await service.getIssues({ principal: nobody, input: { scope: "test.teams" } });
    expect(out.groups).toEqual([]);
    expect(out.outsideScope).toEqual({ down: 0, degraded: 0 });
  });

  it("without a directory a team caller is checked on the systems that have an issue", async () => {
    const service = setup({ readable: null, grants: ["s3"] });
    const out = await service.getIssues({ principal: teamHolder, input: { scope: "test.teams" } });
    expect(out.outsideScope).toEqual({ down: 0, degraded: 1 });
  });

  it("is null for the all scope, for a system filter and for a guest", async () => {
    const service = setup();
    expect((await service.getIssues({ principal: globalHolder, input: { scope: "all" } })).outsideScope).toBeNull();
    expect(
      (await service.getIssues({ principal: globalHolder, input: { systemIds: ["s1"] } })).outsideScope,
    ).toBeNull();
  });

  it("follows the environment filter like the listed groups", async () => {
    const registry = createTriageRegistry();
    registry.addSource({ source: {
        sourceId: "test.healthcheck", title: "Test title",
        kinds: [testKind("test.check")],
        accessRule: hcRule,
        readAll: async () => [
          draft({ systemId: "s1" }),
          draft({ systemId: "s2", environmentId: "prod" }),
          draft({ systemId: "s3", environmentId: "dev" }),
        ],
      }, owner: meta });
    registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution(["s1"]), defaultCandidate: true }), owner: meta });
    registry.setDirectory({ directory: {
        describeSystems: async () => [],
        listReadableSystemIds: async () => ["s1", "s2", "s3"],
      }, owner: meta });
    const service = createTriageService({
      registry,
      cache: memoryCache(),
      store: emptyStore,
      resolver: grantsResolver([]),
      emitChanged: () => {},
      logger: { warn: () => {} },
      now: () => NOW,
    });
    const out = await service.getIssues({
      principal: globalHolder,
      input: { scope: "test.teams", environmentId: "prod" },
    });
    expect(out.outsideScope).toEqual({ down: 1, degraded: 0 });
  });
});

describe("getIssues.earlySignals", () => {
  const earlyDrafts = [
    draft({ systemId: "s1", severity: "info" }),
    draft({ systemId: "s2", severity: "info" }),
    draft({ systemId: "s4", severity: "info" }),
  ];
  const early = (): TriageEarlySignals & { href: ReturnType<typeof mock> } => ({
    readAll: async () => earlyDrafts,
    href: mock(({ systemIds }: { systemIds: readonly string[] }) =>
      systemIds.length === 0 ? null : `/anomalies?n=${systemIds.length}`,
    ),
  });

  it("counts the readable systems in scope and links to the contributor's page", async () => {
    const source = early();
    const service = setup({ early: source });
    const out = await service.getIssues({ principal: globalHolder, input: { scope: "test.teams" } });
    // Only s1 is in the My teams scope; s2 is outside it, s4 is unreadable.
    expect(out.earlySignals).toEqual({ systemCount: 1, href: "/anomalies?n=1" });
    expect(source.href).toHaveBeenCalledWith({ systemIds: ["s1"] });
    // They are signals, not issues: nothing is listed for them.
    expect(out.groups.flatMap((g) => g.issues.map((i) => i.source))).toEqual(["test.healthcheck"]);
  });

  it("the all scope counts every readable system with a signal, never the private one", async () => {
    const service = setup({ early: early() });
    const out = await service.getIssues({ principal: globalHolder, input: { scope: "all" } });
    expect(out.earlySignals).toEqual({ systemCount: 2, href: "/anomalies?n=2" });
  });

  it("a team caller counts only the granted systems; without the source's rule or grants it is null", async () => {
    const team = setup({ early: early(), grants: ["s2"] });
    expect(
      (await team.getIssues({ principal: teamHolder, input: { scope: "all" } })).earlySignals,
    ).toEqual({ systemCount: 1, href: "/anomalies?n=1" });
    const none = setup({ early: early(), grants: [] });
    expect(
      (await none.getIssues({ principal: nobody, input: { scope: "all" } })).earlySignals,
    ).toBeNull();
  });

  it("is null when nothing contributes early signals, and a failing source counts nothing", async () => {
    expect((await setup().getIssues({ principal: globalHolder, input: {} })).earlySignals).toBeNull();
    const failing = setup({
      early: {
        readAll: async () => {
          throw new Error("db down");
        },
        href: () => "/x",
      },
    });
    expect((await failing.getIssues({ principal: globalHolder, input: {} })).earlySignals).toBeNull();
  });
});
