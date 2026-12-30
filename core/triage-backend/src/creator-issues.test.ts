import { describe, expect, it } from "bun:test";
import { defineAccessRule, testPluginMetadata } from "@checkstack/common";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import type { TriageAckStore } from "./ack-store";
import type { TriageWallCreator } from "@checkstack/triage-backend-api";
import { createCreatorIssueReader } from "./creator-issues";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import { createTriageRegistry } from "./registry";
import { createTriageService, type TriageSourceCache } from "./service";
import { testKind } from "./kinds.test-utils";

/**
 * The wall's health panel reads the system verdict through the link CREATOR's
 * own access, not through a service client that sees every source. These tests
 * pin that: the same system, the same issues, a different verdict per creator.
 */

const incidentRule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "incident" }), label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "i" });
const checkRule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "healthcheck" }), label: "Status", labelPlural: "Statuses", resource: "status", level: "read", description: "s" });

const store = {
  listAcks: async () => new Map(),
  listSnoozes: async () => new Map(),
  deleteAcks: async () => {},
  deleteJudgedAcks: async () => {},
} as unknown as TriageAckStore;

const cache: TriageSourceCache = {
  read: ({ load }) => load(),
  evict: async () => {},
};

function serviceWith({ teamGrants }: { teamGrants: string[] }) {
  const registry = createTriageRegistry();
  const meta = testPluginMetadata({ pluginId: "test" });
  const drafts = (title: string): TriageIssueDraft[] => [
    { systemId: "s1", dedupeKey: title, severity: "error", title },
  ];
  registry.addSource({ source: {
      id: "test.healthcheck", label: "Test title",
      kinds: [testKind("test.check")],
      accessRule: checkRule,
      readAll: async () => [],
    }, owner: meta });
  registry.addSource({ source: {
      id: "test.incident", label: "Test title",
      kinds: [testKind("test.incident")],
      accessRule: incidentRule,
      readAll: async () => drafts("Checkout outage"),
    }, owner: meta });
  registry.setDirectory({ directory: {
      describeSystems: async ({ systemIds }) =>
        systemIds.map((id) => ({ id, name: id, href: null, ownerTeam: null })),
    }, owner: meta });
  const resolver: SystemAccessResolver = {
    accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) =>
      hasGlobalAccess ? systemIds : systemIds.filter((id) => teamGrants.includes(id)),
  };
  return createTriageService({
    registry,
    cache,
    store,
    resolver,
    emitChanged: () => {},
    logger: { warn: () => {} },
    now: () => new Date("2026-12-07T12:00:00Z"),
  });
}

const creator = (overrides: Partial<TriageWallCreator>): TriageWallCreator => ({
  id: "creator",
  name: "Creator",
  roles: [],
  accessRules: [],
  teamIds: [],
  ...overrides,
});

const verdictOf = async ({
  teamGrants,
  who,
}: {
  teamGrants: string[];
  who: TriageWallCreator;
}) => {
  const readIssues = createCreatorIssueReader({
    service: serviceWith({ teamGrants }),
    creator: who,
  });
  const groups = await readIssues({ systemIds: ["s1"] });
  return groups.find((g) => g.systemId === "s1")?.status;
};

describe("createCreatorIssueReader", () => {
  it("a creator who holds the source's rule globally sees its issue", async () => {
    expect(
      await verdictOf({
        teamGrants: [],
        who: creator({
          accessRules: ["triage.issues.read", "incident.incident.read"],
        }),
      }),
    ).toBe("down");
  });

  it("a creator with a team grant on the system sees it", async () => {
    expect(
      await verdictOf({ teamGrants: ["s1"], who: creator({ teamIds: ["t1"] }) }),
    ).toBe("down");
  });

  it("a creator without the rule or a grant does NOT see the issue (no verdict)", async () => {
    expect(await verdictOf({ teamGrants: [], who: creator({}) })).toBeUndefined();
  });

  it("an empty system list reads nothing", async () => {
    const readIssues = createCreatorIssueReader({
      service: serviceWith({ teamGrants: [] }),
      creator: creator({}),
    });
    expect(await readIssues({ systemIds: [] })).toEqual([]);
  });
});
