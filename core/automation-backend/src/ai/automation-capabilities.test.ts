import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import {
  ListCapabilitiesOutputSchema,
  GetCapabilitySchemaOutputSchema,
} from "@checkstack/ai-common";
import {
  createAutomationListCapabilitiesTool,
  createAutomationGetCapabilitySchemaTool,
} from "./automation-capabilities";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["automation.automation.read"],
};

/** A real-shaped trigger config schema; the round-trip must preserve it. */
const TRIGGER = {
  qualifiedId: "incident.created",
  displayName: "Incident created",
  description: "Fires when an incident opens",
  category: "Incidents",
  ownerPluginId: "incident",
  payloadSchema: {
    type: "object",
    properties: { incidentId: { type: "string" } },
  },
  configSchema: {
    type: "object",
    properties: { severity: { type: "string", enum: ["low", "high"] } },
    required: ["severity"],
  },
};

const ACTION_CONFIG_SCHEMA = {
  type: "object",
  properties: {
    channel: { type: "string", description: "Slack channel" },
    message: { type: "string" },
  },
  required: ["channel", "message"],
  additionalProperties: false,
};

const ACTION = {
  qualifiedId: "slack.postMessage",
  displayName: "Post Slack message",
  description: "Send a message to a Slack channel",
  category: "Notifications",
  ownerPluginId: "slack",
  configSchema: ACTION_CONFIG_SCHEMA,
  consumes: [],
};

const ARTIFACT_TYPE = {
  qualifiedId: "incident.summary",
  displayName: "Incident summary",
  description: "A structured incident summary artifact",
  ownerPluginId: "incident",
  schema: {
    type: "object",
    properties: { title: { type: "string" } },
    required: ["title"],
  },
};

/** A state outcome usable as trigger and condition, with params. */
const OUTCOME = {
  qualifiedId: "healthcheck.system_becomes_unhealthy",
  label: "System becomes unhealthy",
  description: "A system's health turns unhealthy",
  conditionLabel: "System is unhealthy",
  domain: "health",
  entityKind: "health",
  shape: "state" as const,
  ownerPluginId: "healthcheck",
  targetDimensions: ["systems", "groups", "environments", "teams"] as Array<
    "systems" | "groups" | "environments" | "teams"
  >,
  conditionOnly: false,
  condition: true,
  behaviors: ["each", "first", "all"] as Array<"each" | "first" | "all">,
  supportsAggregate: true,
  supportsHeldSince: true,
  paramsSchema: {
    type: "object",
    properties: { includeDegraded: { type: "boolean", default: false } },
  },
};

/** A condition-only outcome (no trigger), e.g. "System is in maintenance". */
const CONDITION_ONLY = {
  ...OUTCOME,
  qualifiedId: "maintenance.system_in_maintenance",
  label: "System enters maintenance",
  conditionLabel: "System is in maintenance",
  domain: "maintenance",
  entityKind: "maintenance",
  targetDimensions: ["systems", "groups"] as Array<"systems" | "groups">,
  conditionOnly: true,
  supportsHeldSince: false,
  paramsSchema: undefined,
};

/** The trigger the outcome compiles to (listTriggers serves it too). */
const OUTCOME_TRIGGER = {
  ...TRIGGER,
  qualifiedId: OUTCOME.qualifiedId,
  displayName: OUTCOME.label,
  outcome: {
    domain: "health",
    entityKind: "health",
    shape: "state" as const,
    targetDimensions: OUTCOME.targetDimensions,
  },
};

function fakeAutomationRpcClient({
  outcomes = [],
}: { outcomes?: unknown[] } = {}): RpcClient {
  return stubRpcClient({
    forPlugin: () => ({
      listOutcomes: mock(() => Promise.resolve({ items: outcomes })),
      listTriggers: mock(() =>
        Promise.resolve({
          items: outcomes.length > 0 ? [TRIGGER, OUTCOME_TRIGGER] : [TRIGGER],
        }),
      ),
      listActions: mock(() => Promise.resolve({ items: [ACTION] })),
      listArtifactTypes: mock(() =>
        Promise.resolve({ items: [ARTIFACT_TYPE] }),
      ),
    }),
  });
}

describe("automation.listCapabilities tool", () => {
  test("declares read effect gated by the automation read rule", () => {
    const tool = createAutomationListCapabilitiesTool();
    expect(tool.name).toBe("automation.listCapabilities");
    expect(tool.effect).toBe("read");
    expect(tool.requiredAccessRules).toEqual(["automation.automation.read"]);
    // read tools never define a dryRun
    expect(tool.dryRun).toBeUndefined();
  });

  test("maps triggers, actions, and artifact-types to roles with compact summaries", async () => {
    const tool = createAutomationListCapabilitiesTool();
    const out = await tool.execute({
      input: {},
      principal,
      rpcClient: fakeAutomationRpcClient(),
    });
    expect(ListCapabilitiesOutputSchema.safeParse(out).success).toBe(true);
    expect(out.context).toBe("automation");
    expect(out.truncated).toBe(false);

    const trigger = out.entries.find((e) => e.id === "incident.created");
    const action = out.entries.find((e) => e.id === "slack.postMessage");
    const artifactType = out.entries.find((e) => e.id === "incident.summary");
    expect(trigger?.role).toBe("trigger");
    expect(action?.role).toBe("action");
    expect(artifactType?.role).toBe("artifact-type");

    // Compact summary only - never the full schema.
    expect(trigger?.configSummary).toEqual([
      { name: "severity", type: "enum", required: true },
    ]);
    expect(action?.configSummary).toEqual([
      { name: "channel", type: "string", required: true },
      { name: "message", type: "string", required: true },
    ]);
    expect(
      (trigger as unknown as Record<string, unknown>).configSchema,
    ).toBeUndefined();
  });
});

describe("automation.getCapabilitySchema tool", () => {
  test("declares read effect gated by the automation read rule", () => {
    const tool = createAutomationGetCapabilitySchemaTool();
    expect(tool.name).toBe("automation.getCapabilitySchema");
    expect(tool.effect).toBe("read");
    expect(tool.requiredAccessRules).toEqual(["automation.automation.read"]);
    expect(tool.dryRun).toBeUndefined();
  });

  test("returns ONE kind's FULL config schema intact (round-trip)", async () => {
    const tool = createAutomationGetCapabilitySchemaTool();
    const out = await tool.execute({
      input: { kind: "slack.postMessage" },
      principal,
      rpcClient: fakeAutomationRpcClient(),
    });
    expect(GetCapabilitySchemaOutputSchema.safeParse(out).success).toBe(true);
    expect(out.context).toBe("automation");
    expect(out.id).toBe("slack.postMessage");
    expect(out.role).toBe("action");
    // The crux: the FULL schema is returned unchanged.
    expect(out.configSchema).toEqual(ACTION_CONFIG_SCHEMA);
  });

  test("returns a trigger's full config schema", async () => {
    const tool = createAutomationGetCapabilitySchemaTool();
    const out = await tool.execute({
      input: { kind: "incident.created" },
      principal,
      rpcClient: fakeAutomationRpcClient(),
    });
    expect(out.role).toBe("trigger");
    expect(out.configSchema).toEqual(TRIGGER.configSchema);
  });

  test("automation kinds never expose resultSchema/assertionOperators (collector-only)", async () => {
    const tool = createAutomationGetCapabilitySchemaTool();
    const out = await tool.execute({
      input: { kind: "incident.created" },
      principal,
      rpcClient: fakeAutomationRpcClient(),
    });
    expect(out.resultSchema).toBeUndefined();
    expect(out.assertionOperators).toBeUndefined();
  });

  test("throws a clear error for an unknown kind", async () => {
    const tool = createAutomationGetCapabilitySchemaTool();
    await expect(
      tool.execute({
        input: { kind: "does-not-exist" },
        principal,
        rpcClient: fakeAutomationRpcClient(),
      }),
    ).rejects.toThrow(/unknown.*does-not-exist/i);
  });
});

describe("outcome capabilities (AI parity)", () => {
  const withOutcomes = () =>
    fakeAutomationRpcClient({ outcomes: [OUTCOME, CONDITION_ONLY] });

  test("emits outcome_trigger and outcome_condition entries with dimensions, labels and a complete example", async () => {
    const out = await createAutomationListCapabilitiesTool().execute({
      input: {},
      principal,
      rpcClient: withOutcomes(),
    });
    expect(ListCapabilitiesOutputSchema.safeParse(out).success).toBe(true);
    const unhealthy = out.entries.filter((e) => e.id === OUTCOME.qualifiedId);
    // Listed once as an outcome trigger (not again as a plain trigger) and
    // once as a condition.
    expect(unhealthy.map((e) => e.role)).toEqual(["outcome_trigger", "outcome_condition"]);
    const [trigger, condition] = unhealthy;
    expect(trigger?.displayName).toBe("System becomes unhealthy");
    expect(trigger?.category).toBe("health");
    expect(trigger?.outcome).toEqual({
      domain: "health",
      targetDimensions: ["systems", "groups", "environments", "teams"],
      behaviors: ["each", "first", "all"],
      conditionLabel: "System is unhealthy",
    });
    expect(trigger?.configSummary).toEqual([
      { name: "includeDegraded", type: "boolean", required: false },
    ]);
    expect(trigger?.example).toEqual({
      event: OUTCOME.qualifiedId,
      target: {
        groups: ["REPLACE_WITH_GROUP_ID"],
        exclude: { systems: ["REPLACE_WITH_SYSTEM_ID"] },
      },
      behavior: "each",
      config: { includeDegraded: false },
      for: { minutes: 5 },
    });
    expect(condition?.displayName).toBe("System is unhealthy");
    expect(condition?.outcome?.conditionFor).toBe(true);
    // Conditions prefer "this run's system" over hard-coded ids.
    expect(condition?.example).toEqual({
      outcome: {
        id: OUTCOME.qualifiedId,
        target: { subject: true },
        match: "any",
        ifNoSubject: "fail",
        config: { includeDegraded: false },
      },
    });
    expect(condition?.description).toContain("subject: true");
    // A condition-only outcome has no trigger entry.
    expect(
      out.entries
        .filter((e) => e.id === CONDITION_ONLY.qualifiedId)
        .map((e) => e.role),
    ).toEqual(["outcome_condition"]);
  });

  test("getCapabilitySchema returns an outcome's params schema, dimensions and example", async () => {
    const out = await createAutomationGetCapabilitySchemaTool().execute({
      input: { kind: OUTCOME.qualifiedId },
      principal,
      rpcClient: withOutcomes(),
    });
    expect(GetCapabilitySchemaOutputSchema.safeParse(out).success).toBe(true);
    expect(out.role).toBe("outcome_trigger");
    expect(out.configSchema).toEqual(OUTCOME.paramsSchema);
    expect(out.outcome?.targetDimensions).toContain("groups");
    expect(out.example).toMatchObject({ event: OUTCOME.qualifiedId });
  });
});

describe("builtinStepCatalogEntries", () => {
  test("lists find_artifact and close_artifact with schema-valid examples", async () => {
    const { builtinStepCatalogEntries } = await import("./automation-capabilities");
    const { FindArtifactActionSchema, CloseArtifactActionSchema } = await import(
      "@checkstack/automation-common"
    );
    const entries = builtinStepCatalogEntries();
    expect(entries.map((e) => [e.id, e.role])).toEqual([
      ["find_artifact", "step"],
      ["close_artifact", "step"],
    ]);
    expect(FindArtifactActionSchema.safeParse(entries[0]?.example).success).toBe(true);
    expect(CloseArtifactActionSchema.safeParse(entries[1]?.example).success).toBe(true);
    expect(entries[0]?.configSummary?.map((f) => f.name)).toContain("key");
  });
});
