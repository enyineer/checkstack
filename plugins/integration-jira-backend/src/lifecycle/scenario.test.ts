import { testPluginMetadata, Versioned } from "@checkstack/common";
/**
 * END-TO-END SIMULATION: "Mirror Jira issues as incidents".
 *
 * Drives a fake Jira through the REAL issue-lifecycle poller, the REAL
 * automation trigger fan-in (`setupTriggerSubscriptions` over an in-memory
 * hook bus) and the REAL dispatch engine, running the shipped template's own
 * definition. Only the incident actions are stand-ins (same qualified ids and
 * config shapes as `incident.create` / `add_update` / `resolve`), because the
 * Jira plugin must not depend on the incident plugin.
 *
 * Story: an issue gets the `checkstack` label -> an incident opens; the issue
 * changes -> the SAME incident gets an update; the issue is deleted -> the
 * SAME incident is resolved. A second issue runs alongside and is closed in
 * Jira. Every later run finds "its" incident with the template's
 * `find_artifact` step (keyed by the issue) - no ids typed by hand.
 */
import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { type HookEventMeta } from "@checkstack/backend-api";
import {
  AutomationDefinitionSchema,
  toAutomationTemplate,
  type Automation,
} from "@checkstack/automation-common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { pluginMetadata } from "@checkstack/integration-jira-common";
import { defineArtifactType, defineAction } from "@checkstack/automation-backend-api";
// Engine internals (not part of the package API) - test-only deep imports.
import { createActionRegistry } from "@checkstack/automation-backend/src/action-registry";
import { createTriggerRegistry } from "@checkstack/automation-backend/src/trigger-registry";
import { createArtifactTypeRegistry } from "@checkstack/automation-backend/src/artifact-type-registry";
import { setupTriggerSubscriptions } from "@checkstack/automation-backend/src/dispatch/trigger-subscriber";
import { makeDispatchDeps } from "@checkstack/automation-backend/src/dispatch/test-fixtures";
import { validateTemplates } from "@checkstack/automation-backend/src/validate-templates";
import type { AutomationStore } from "@checkstack/automation-backend/src/automation-store";
import { pollWatch, SWEEP_INTERVAL_MS, type IssuePageSource } from "./poller";
import { createJiraIssueTriggers, issueChangedHook } from "./triggers";
import { mirrorJiraIssuesAsIncidents } from "./template";
import type { IssueSnapshot } from "./issue-snapshot";
import { createFakeStore, rawIssue, snapshot } from "./test-fixtures";

const CONNECTION = "jira-prod";
const T0 = new Date("2026-12-01T12:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

// ─── Stand-in incident plugin ──────────────────────────────────────────

interface FakeIncident {
  id: string;
  title: string;
  status: "investigating" | "resolved";
  updates: string[];
}

const incidentArtifact = defineArtifactType({
  id: "incident",
  label: "Incident",
  schema: z.object({
    incidentId: z.string(),
    status: z.string(),
    severity: z.string(),
    systemIds: z.array(z.string()),
  }),
});

function createIncidentPlugin() {
  const incidents: FakeIncident[] = [];
  const byId = (id: string | undefined) => incidents.find((i) => i.id === id);

  const create = defineAction({ category: "Test",
    id: "create",
    label: "Create incident",
    produces: incidentArtifact,
    config: new Versioned({
      version: 1,
      schema: z.object({
        title: z.string().min(1).max(200).describe("Title"),
        description: z.string().max(1000).optional().describe("Description"),
        severity: z.enum(["minor", "major", "critical"]).describe("Severity"),
        systemIds: z
          .array(z.string().max(100).describe("A system"))
          .min(1)
          .max(100)
          .describe("Systems"),
        initialMessage: z.string().max(1000).optional().describe("Message"),
      }),
    }),
    execute: async ({ config }) => {
      const incident: FakeIncident = {
        id: `inc-${incidents.length + 1}`,
        title: config.title,
        status: "investigating",
        updates: config.initialMessage ? [config.initialMessage] : [],
      };
      incidents.push(incident);
      return {
        ok: true,
        artifact: {
          incidentId: incident.id,
          status: incident.status,
          severity: config.severity,
          systemIds: config.systemIds,
        },
      };
    },
  });

  const addUpdate = defineAction({ category: "Test",
    id: "add_update",
    label: "Add incident update",
    consumes: [incidentArtifact],
    config: new Versioned({
      version: 1,
      schema: z.object({
        incidentId: z.string().max(100).optional().describe("Incident"),
        message: z.string().min(1).max(1000).describe("Message"),
      }),
    }),
    execute: async ({ config }) => {
      const incident = byId(config.incidentId);
      if (!incident) return { ok: false, error: `Incident ${config.incidentId} not found` };
      incident.updates.push(config.message);
      return { ok: true };
    },
  });

  const resolve = defineAction({ category: "Test",
    id: "resolve",
    label: "Resolve incident",
    consumes: [incidentArtifact],
    config: new Versioned({
      version: 1,
      schema: z.object({
        incidentId: z.string().max(100).optional().describe("Incident"),
        message: z.string().max(1000).optional().describe("Message"),
      }),
    }),
    execute: async ({ config }) => {
      const incident = byId(config.incidentId);
      if (!incident) return { ok: false, error: `Incident ${config.incidentId} not found` };
      incident.status = "resolved";
      if (config.message) incident.updates.push(config.message);
      return { ok: true };
    },
  });

  return {
    incidents,
    actions: [create, addUpdate, resolve],
  };
}

// ─── The automation, as an operator would save it from the template ────

function automationFromTemplate(): Automation {
  // Fill the template's placeholders exactly as the editor asks the operator to.
  const filled = JSON.parse(
    JSON.stringify(mirrorJiraIssuesAsIncidents.definition)
      .replaceAll("REPLACE_JIRA_CONNECTION", CONNECTION)
      .replaceAll("REPLACE_PROJECT", "OPS")
      .replaceAll("REPLACE_SYSTEM", "sys-payments"),
  );
  return {
    id: "auto-jira-mirror",
    name: "Mirror Jira issues as incidents",
    status: "enabled",
    definition: AutomationDefinitionSchema.parse(filled),
    runAs: "app-automation",
    createdAt: T0,
    updatedAt: T0,
  };
}

function storeFor(automation: Automation): AutomationStore {
  const loaded = {
    id: automation.id,
    name: automation.name,
    status: automation.status,
    definition: automation.definition,
    runAs: automation.runAs ?? null,
  };
  const nope = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    create: nope,
    update: nope,
    delete: async () => {},
    toggle: nope,
    getById: async () => automation,
    list: async () => ({ items: [automation], total: 1 }),
    listGroups: async () => [],
    findEnabledByTriggerEvent: async (event) =>
      automation.definition.triggers.some((t) => t.event === event) ? [loaded] : [],
    listEnabled: async () => [loaded],
  };
}

// ─── Fake Jira ──────────────────────────────────────────────────────────

function createFakeJira() {
  const issues = new Map<string, IssueSnapshot>();
  const client: IssuePageSource = {
    // The poller only ever asks "what changed recently in project X"; the
    // fake returns every live issue and lets the snapshot diff sort it out
    // (the real JQL window is covered by poller.test.ts).
    async searchIssuesPage() {
      return { issues: [...issues.values()].map((s) => rawIssue(s)) };
    },
    async getIssuesByIds(ids) {
      return {
        issues: ids
          .map((id) => issues.get(id))
          .filter((s): s is IssueSnapshot => s !== undefined)
          .map((s) => rawIssue(s)),
      };
    },
  };
  return {
    client,
    upsert(now: Date, patch: Partial<IssueSnapshot> & { issueId: string }) {
      const existing = issues.get(patch.issueId);
      issues.set(patch.issueId, {
        ...(existing ?? snapshot({ createdAt: now.toISOString() })),
        ...patch,
        updatedAt: now.toISOString(),
      });
    },
    delete(issueId: string) {
      issues.delete(issueId);
    },
  };
}

// ─── Wiring ─────────────────────────────────────────────────────────────

async function setupWorld() {
  const triggers = createTriggerRegistry();
  for (const t of createJiraIssueTriggers()) triggers.register(t, pluginMetadata);
  const incidentPlugin = createIncidentPlugin();
  const actions = createActionRegistry();
  for (const a of incidentPlugin.actions) actions.register(a, testPluginMetadata({ pluginId: "incident" }));
  // The engine validates every produced artifact against its registered type.
  const artifactTypes = createArtifactTypeRegistry();
  artifactTypes.register(incidentArtifact, testPluginMetadata({ pluginId: "incident" }));

  const { deps, runs } = makeDispatchDeps({ actions, triggers, artifactTypes });
  const automation = automationFromTemplate();

  // In-memory hook bus standing in for the platform event bus.
  const listeners = new Map<string, Array<(p: unknown, m?: HookEventMeta) => Promise<void>>>();
  await setupTriggerSubscriptions({
    deps,
    automationStore: storeFor(automation),
    logger: createMockLogger(),
    onHook: ({ hook, listener }) => {
      const list = listeners.get(hook.id) ?? [];
      list.push(listener as (p: unknown) => Promise<void>);
      listeners.set(hook.id, list);
      return async () => {};
    },
  });

  const jira = createFakeJira();
  const pollerStore = createFakeStore();
  const tick = (now: Date) =>
    pollWatch({
      watch: { connectionId: CONNECTION, projectKey: "OPS" },
      client: jira.client,
      store: pollerStore,
      baseUrl: "https://acme.atlassian.net",
      now,
      logger: createMockLogger(),
      emit: async (payload) => {
        for (const listener of listeners.get(issueChangedHook.id) ?? []) {
          await listener(payload);
        }
      },
    });

  return { jira, tick, incidents: incidentPlugin.incidents, runs, triggers, actions };
}

describe("simulation: mirror Jira issues as incidents", () => {
  it("the template passes the platform's boot-time template validation", async () => {
    const { triggers, actions } = await setupWorld();
    const result = await validateTemplates({
      templates: [
        toAutomationTemplate({
          template: {
            ...mirrorJiraIssuesAsIncidents,
            id: `${pluginMetadata.pluginId}.${mirrorJiraIssuesAsIncidents.id}`,
          },
          ownerPluginId: pluginMetadata.pluginId,
        }),
      ],
      triggerRegistry: triggers,
      actionRegistry: actions,
    });
    expect(result.invalid.map((i) => i.issues)).toEqual([]);
    expect(result.unavailable).toEqual([]);
    expect(result.valid).toHaveLength(1);
  });

  it("opens, updates and resolves ONE incident per issue across separate runs", async () => {
    const { jira, tick, incidents, runs } = await setupWorld();

    // An unrelated, pre-existing issue. The first poll baselines silently.
    jira.upsert(at(-60), { issueId: "1", issueKey: "OPS-1", summary: "Old ticket" });
    await tick(T0);
    expect(incidents).toEqual([]);

    // OPS-2 is created WITH the label -> incident #1.
    jira.upsert(at(1), {
      issueId: "2",
      issueKey: "OPS-2",
      summary: "Checkout returns 502",
      labels: ["checkstack"],
    });
    await tick(at(2));
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({
      id: "inc-1",
      title: "OPS-2: Checkout returns 502",
      status: "investigating",
    });

    // Someone edits OPS-2 -> an update lands on THAT incident.
    jira.upsert(at(3), { issueId: "2", summary: "Checkout returns 502 for EU", status: "In Progress", statusCategory: "indeterminate" });
    await tick(at(4));
    expect(incidents).toHaveLength(1);
    expect(incidents[0]?.updates.at(-1)).toBe(
      "Jira OPS-2 changed (status, summary). Status: In Progress.",
    );

    // OPS-3 is created WITHOUT the label: nothing. Then the label is added:
    // incident #2 - and NO "updated" run for the same change.
    jira.upsert(at(5), { issueId: "3", issueKey: "OPS-3", summary: "Slow search" });
    await tick(at(6));
    expect(incidents).toHaveLength(1);
    jira.upsert(at(7), { issueId: "3", labels: ["checkstack"] });
    await tick(at(8));
    expect(incidents).toHaveLength(2);
    expect(incidents[1]).toMatchObject({ id: "inc-2", title: "OPS-3: Slow search", updates: ["Opened from Jira issue OPS-3 (To Do)."] });

    // OPS-2 is DELETED in Jira. The deletion sweep (every 10 min) notices
    // and the run resolves incident #1 - not #2.
    jira.delete("2");
    await tick(at(9)); // sweep not due yet
    expect(incidents[0]?.status).toBe("investigating");
    await tick(new Date(at(8).getTime() + SWEEP_INTERVAL_MS));
    expect(incidents[0]?.status).toBe("resolved");
    expect(incidents[0]?.updates.at(-1)).toBe(
      "Jira issue OPS-2 was closed, deleted, or no longer matches.",
    );
    expect(incidents[1]?.status).toBe("investigating");

    // OPS-3 is closed in Jira ('exclude Done') -> incident #2 resolved.
    jira.upsert(at(30), { issueId: "3", status: "Done", statusCategory: "done" });
    await tick(at(31));
    expect(incidents[1]?.status).toBe("resolved");

    // Every run succeeded; skipped branches are not failures.
    expect([...runs.runs.values()].map((r) => r.status)).toEqual(
      expect.arrayContaining(["success"]),
    );
    expect([...runs.runs.values()].filter((r) => r.status !== "success")).toEqual([]);
  });

  it("resolves the incident when the issue is moved to another project", async () => {
    const { jira, tick, incidents, runs } = await setupWorld();
    await tick(T0);
    jira.upsert(at(1), { issueId: "2", issueKey: "OPS-42", summary: "Checkout", labels: ["checkstack"] });
    await tick(at(2));
    expect(incidents.map((i) => i.status)).toEqual(["investigating"]);

    jira.upsert(at(3), { issueId: "2", issueKey: "NEW-7", projectKey: "NEW" });
    await tick(new Date(at(2).getTime() + SWEEP_INTERVAL_MS));
    expect(incidents.map((i) => i.status)).toEqual(["resolved"]);
    expect([...runs.runs.values()].filter((r) => r.status !== "success")).toEqual([]);
  });

  it("does nothing on update / close for an issue that never got an incident", async () => {
    const { jira, tick, incidents, runs } = await setupWorld();
    // OPS-9 already carried the label BEFORE the automation started watching.
    jira.upsert(at(-5), { issueId: "9", issueKey: "OPS-9", labels: ["checkstack"] });
    await tick(T0);

    jira.upsert(at(1), { issueId: "9", summary: "edited" });
    await tick(at(2));
    jira.upsert(at(3), { issueId: "9", labels: [] });
    await tick(at(4));

    expect(incidents).toEqual([]);
    expect([...runs.runs.values()].filter((r) => r.status !== "success")).toEqual([]);
  });
});
