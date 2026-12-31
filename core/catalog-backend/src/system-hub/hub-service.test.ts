import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import type { CatalogAccessAuth } from "@checkstack/catalog-common";
import { createSystemHubService, type SystemHubPlatformClients } from "./hub-service";
import type { SystemHubContributor } from "@checkstack/catalog-backend-api";
import { createTriageStatusSource } from "./platform-sources";
import type { RegisteredSystemHubContributor } from "./registry";

const NOW = new Date("2026-12-07T12:00:00Z");

const auth: CatalogAccessAuth = {
  getAnonymousAccessRules: async () => [],
  filterPublicObjectIds: async ({ objectIds }) => objectIds,
  listAccessibleObjectIds: async ({ objectIds, hasGlobalAccess }) =>
    hasGlobalAccess ? objectIds : [],
};

function clients(
  overrides: Partial<SystemHubPlatformClients> = {},
): SystemHubPlatformClients {
  return {
    statusPages: {
      listSystemReferences: async () => ({
        pages: [
          {
            id: "page-1",
            name: "Public status",
            slug: "public",
            published: true,
            components: [{ widgetType: "healthcheck.system-status", label: "Checkout" }],
          },
        ],
      }),
    },
    automations: {
      listRunsForSystem: async () => ({
        automations: [
          {
            id: "auto-1",
            name: "Restart pods",
            enabled: true,
            runs: [
              {
                id: "run-1",
                automationId: "auto-1",
                triggerId: "t",
                triggerEventId: "healthcheck.system_degraded",
                contextKey: "sys-1",
                status: "failed",
                errorMessage: "kubectl exited 1",
                failedSteps: 1,
                problem: '"Run a script" failed: kubectl exited 1',
                startedAt: new Date("2026-12-07T11:00:00Z"),
              },
            ],
          },
        ],
      }),
    },
    gitops: {
      listProvenanceEvents: async () => ({
        events: [
          {
            id: "ev-1",
            namespace: "checkstack.dev",
            kind: "System",
            entityId: "sys-1",
            entityName: "checkout",
            providerId: "p",
            repository: "acme/infra",
            filePath: "systems/checkout.yaml",
            at: new Date("2026-12-07T10:00:00Z"),
            hash: "abcdef1234",
            previousHash: null,
            outcome: "updated",
            errorMessage: null,
          },
        ],
      }),
    },
    triage: { getIssues: async () => ({ groups: [] }) as never },
    ...overrides,
  };
}

function registered(
  contributor: SystemHubContributor,
): RegisteredSystemHubContributor {
  return { contributor, pluginId: contributor.id };
}

const featureRule = defineAccessRule({ plugin: { pluginId: "feature" }, label: "Feature", labelPlural: "Features", resource: "feature", level: "read", description: "Read the feature" });

const healthcheck: SystemHubContributor = {
  id: "healthcheck",
  label: "health checks",
  feedsReach: false,
  access: { kind: "system", rule: featureRule },
  readSituation: async () => ({
    accessible: true,
    value: {
      status: {
        status: "down",
        since: new Date("2026-12-07T11:48:00Z"),
        sinceEnvironmentId: "env-prod",
        environments: [{ environmentId: "env-prod", status: "down" }],
      },
    },
  }),
  readActivity: async ({ before }) => ({
    accessible: true,
    value: [
      {
        id: "healthcheck:t1",
        sourceId: "healthcheck",
        kind: "status",
        at: new Date(before.getTime() - 60_000),
        title: "Went down",
        status: "down",
        actor: null,
        href: null,
      },
    ],
  }),
};

const gatedDependency: SystemHubContributor = {
  id: "dependency",
  label: "dependencies",
  feedsReach: true,
  access: {
    kind: "system",
    rule: defineAccessRule({ plugin: { pluginId: "dependency" }, label: "Dependency", labelPlural: "Dependencies", resource: "dependency", level: "read", description: "Read" }),
  },
  readSituation: async () => ({
    accessible: true,
    value: { downstream: { items: [], hiddenCount: 4 } },
  }),
};

function service(contributors: SystemHubContributor[], extra = {}) {
  return createSystemHubService({
    listContributors: () => contributors.map((c) => registered(c)),
    resolveEnvironmentNames: async () => new Map([["env-prod", "production"]]),
    now: () => NOW,
    ...extra,
  });
}

const reader = {
  type: "user" as const,
  id: "u1",
  accessRules: ["catalog.system.read", "feature.feature.read"],
};

describe("system hub service: situation", () => {
  it("merges contributors and the status-page platform source", async () => {
    const situation = await service([healthcheck]).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: reader,
      auth,
      clients: clients(),
    });
    expect(situation.status).toBe("down");
    expect(situation.environments).toEqual([
      { environmentId: "env-prod", name: "production", status: "down" },
    ]);
    expect(situation.reach.statusPageComponents).toEqual([
      {
        statusPageId: "page-1",
        statusPageName: "Public status",
        label: "Checkout",
        published: true,
      },
    ]);
    expect(situation.coverage.checkedSources).toEqual([
      "healthcheck",
      "status-page",
    ]);
    expect(situation.coverage.sourceLabels).toEqual({
      healthcheck: "health checks",
      "status-page": "status pages",
    });
  });

  it("says which failed sources feed the reach", async () => {
    const situation = await service([
      {
        ...gatedDependency,
        readSituation: async () => {
          throw new Error("boom");
        },
      },
    ]).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: { ...reader, accessRules: [...reader.accessRules, "dependency.dependency.read"] },
      auth,
      clients: clients(),
    });
    expect(situation.reach.failedSources).toEqual(["dependency"]);
    expect(situation.coverage.sourceLabels.dependency).toBe("dependencies");
  });

  it("does not call a rule-gated contributor the caller may not read", async () => {
    let called = false;
    const spy: SystemHubContributor = {
      ...gatedDependency,
      readSituation: async () => {
        called = true;
        return { accessible: true, value: {} };
      },
    };
    const situation = await service([spy]).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: reader,
      auth,
      clients: clients(),
    });
    expect(called).toBe(false);
    expect(situation.coverage.inaccessibleSources).toEqual(["dependency"]);
  });

  it("reads the rule-gated contributor for a global holder", async () => {
    const situation = await service([gatedDependency]).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: { ...reader, accessRules: ["dependency.dependency.read"] },
      auth,
      clients: clients(),
    });
    expect(situation.reach.hiddenDownstreamCount).toBe(4);
  });

  it("a system reader without the feature rule gets the source as inaccessible, not its data", async () => {
    const situation = await service([healthcheck]).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: { type: "user", id: "u2", accessRules: ["catalog.system.read"] },
      auth,
      clients: clients(),
    });
    expect(situation.coverage.inaccessibleSources).toContain("healthcheck");
    expect(situation.failing).toEqual([]);
  });

  it("a failing or slow contributor lands in failedSources, the rest still answers", async () => {
    const broken: SystemHubContributor = {
      id: "slo",
      label: "slo",
      feedsReach: false,
      access: { kind: "system", rule: featureRule },
      readSituation: () => new Promise(() => {}),
    };
    const situation = await service([healthcheck, broken], {
      timeoutMs: 10,
    }).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: reader,
      auth,
      clients: clients({
        statusPages: {
          listSystemReferences: () =>
            Promise.reject(Object.assign(new Error("no"), { code: "FORBIDDEN" })),
        },
      }),
    });
    expect(situation.status).toBe("down");
    expect(situation.coverage).toEqual({
      checkedSources: ["healthcheck"],
      inaccessibleSources: ["status-page"],
      failedSources: ["slo"],
      sourceLabels: {
        healthcheck: "health checks",
        slo: "slo",
        "status-page": "status pages",
      },
    });
  });

  it("a dedicated status source (triage seam) never reads better than the measured checks", async () => {
    const situation = await service([healthcheck], {
      statusSource: {
        sourceId: "triage",
        label: "open issues",
        read: async () => ({
          accessible: true,
          value: {
            status: "degraded",
            since: null,
            sinceEnvironmentId: null,
            environments: [],
          },
        }),
      },
    }).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: reader,
      auth,
      clients: clients(),
    });
    // One status model: triage says degraded, the checks say down, so the
    // banner reads down exactly like the Systems list (UX critic H5).
    expect(situation.status).toBe("down");
    expect(situation.coverage.checkedSources).toContain("triage");
    // The contributor's per-environment status survives the replacement.
    expect(situation.environments.map((e) => e.status)).toEqual(["down"]);
  });

  it("the triage source reads the caller's triage group and wins over contributors", async () => {
    const situation = await service([healthcheck], {
      statusSource: createTriageStatusSource(),
    }).readSituation({
      systemId: "sys-1",
      environmentId: null,
      user: reader,
      auth,
      clients: clients({
        triage: {
          getIssues: async () =>
            ({
              groups: [
                {
                  systemId: "sys-1",
                  status: "down",
                  since: "2026-12-07T11:00:00.000Z",
                  issues: [],
                },
              ],
            }) as never,
        },
      }),
    });
    expect(situation.status).toBe("down");
    expect(situation.since?.toISOString()).toBe("2026-12-07T11:00:00.000Z");
    expect(situation.coverage.checkedSources).toContain("triage");
  });

  it("a denied or failing triage source leaves the contributors in charge, unreported", async () => {
    for (const getIssues of [
      () => Promise.reject(Object.assign(new Error("no"), { code: "FORBIDDEN" })),
      () => Promise.reject(new Error("boom")),
    ]) {
      const situation = await service([healthcheck], {
        statusSource: createTriageStatusSource(),
      }).readSituation({
        systemId: "sys-1",
        environmentId: null,
        user: reader,
        auth,
        clients: clients({ triage: { getIssues } }),
      });
      expect(situation.status).toBe("down");
      expect(situation.coverage.inaccessibleSources).not.toContain("triage");
      expect(situation.coverage.failedSources).not.toContain("triage");
    }
  });

  it("a triage group with no status or no group leaves the contributors in charge", async () => {
    for (const groups of [[], [{ systemId: "sys-1", status: null, since: null }]]) {
      const situation = await service([healthcheck], {
        statusSource: createTriageStatusSource(),
      }).readSituation({
        systemId: "sys-1",
        environmentId: null,
        user: reader,
        auth,
        clients: clients({
          triage: { getIssues: async () => ({ groups }) as never },
        }),
      });
      expect(situation.status).toBe("down");
    }
  });

  describe("downstream carries the one system status", () => {
    const downstreamContributor: SystemHubContributor = {
      id: "dependency",
      label: "dependency",
      feedsReach: true,
      access: { kind: "system", rule: featureRule },
      readSituation: async () => ({
        accessible: true,
        value: {
          downstream: {
            items: ["major", "minor", "clean"].map((systemId) => ({
              systemId,
              name: systemId,
              status: "up" as const,
              since: null,
              depth: 1,
            })),
            hiddenCount: 0,
          },
        },
      }),
    };
    const read = (
      triage: SystemHubPlatformClients["triage"],
      environmentId: string | null = null,
    ) =>
      service([downstreamContributor], {
        statusSource: createTriageStatusSource(),
      }).readSituation({
        systemId: "sys-1",
        environmentId,
        user: reader,
        auth,
        clients: clients({ triage }),
      });
    const statuses = (s: Awaited<ReturnType<typeof read>>) =>
      Object.fromEntries(s.reach.downstream.map((d) => [d.systemId, d.status]));

    it("major incident + healthy checks is down, minor-only is up", async () => {
      const seen: unknown[] = [];
      const situation = await read({
        getIssues: async (input: unknown) => {
          seen.push(input);
          return {
            groups: [
              { systemId: "major", status: "down", since: null, issues: [], downstream: [] },
              { systemId: "minor", status: null, since: null, issues: [], downstream: [] },
            ],
          } as never;
        },
      });
      expect(statuses(situation)).toEqual({
        major: "down",
        minor: "up",
        clean: "up",
      });
      // One batched read for all downstream systems, as the caller.
      expect(
        seen.map((input) => (input as { systemIds?: string[] }).systemIds),
      ).toContainEqual(["clean", "major", "minor"]);
    });

    it("passes the situation's environment to triage", async () => {
      const seen: unknown[] = [];
      await read(
        {
          getIssues: async (input: unknown) => {
            seen.push(input);
            return { groups: [] } as never;
          },
        },
        "env-prod",
      );
      expect(
        seen
          .filter((input) => "systemIds" in (input as object))
          .map((input) => (input as { environmentId?: string }).environmentId),
      ).toEqual(["env-prod"]);
    });

    it("keeps the health-only status when triage is denied or fails", async () => {
      for (const error of [
        Object.assign(new Error("no"), { code: "FORBIDDEN" }),
        new Error("boom"),
      ]) {
        const situation = await read({
          getIssues: () => Promise.reject(error),
        });
        expect(statuses(situation)).toEqual({
          major: "up",
          minor: "up",
          clean: "up",
        });
      }
    });
  });

  it("passes the environment scope to contributors", async () => {
    let seen: string | null | undefined;
    const spy: SystemHubContributor = {
      id: "healthcheck",
      label: "healthcheck",
      feedsReach: false,
      access: { kind: "system", rule: featureRule },
      readSituation: async ({ environmentId }) => {
        seen = environmentId;
        return { accessible: true, value: {} };
      },
    };
    await service([spy]).readSituation({
      systemId: "sys-1",
      environmentId: "env-prod",
      user: reader,
      auth,
      clients: clients(),
    });
    expect(seen).toBe("env-prod");
  });
});

describe("system hub service: activity", () => {
  it("merges contributor entries with automation runs and GitOps syncs, newest first", async () => {
    const page = await service([healthcheck]).readActivity({
      systemId: "sys-1",
      limit: 10,
      before: undefined,
      user: reader,
      auth,
      clients: clients(),
    });
    expect(page.items.map((i) => i.kind)).toEqual([
      "status",
      "automation-run",
      "gitops-sync",
    ]);
    const run = page.items[1];
    expect(run.title).toBe('Restart pods: failed · "Run a script" failed: kubectl exited 1');
    expect(run.status).toBe("down");
    expect(run.href).toBe("/automations/auto-1/runs/run-1");
    expect(page.items[2].title).toBe(
      "Synced from systems/checkout.yaml (acme/infra)",
    );
    expect(page.coverage.checkedSources).toEqual([
      "automation",
      "gitops",
      "healthcheck",
    ]);
  });

  it("honors before and limit across sources", async () => {
    const page = await service([healthcheck]).readActivity({
      systemId: "sys-1",
      limit: 1,
      before: new Date("2026-12-07T10:30:00Z"),
      user: reader,
      auth,
      clients: clients(),
    });
    expect(page.items.map((i) => i.id)).toEqual(["healthcheck:t1"]);
  });
});
