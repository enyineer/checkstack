import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { coreServices, type RpcClient } from "@checkstack/backend-api";
import { toJsonSchema, type Logger } from "@checkstack/common";
import { aiAgentRunnerRef, type AgentTaskInput } from "@checkstack/ai-backend-api";
import { createMockLogger, createMockRpcClient, stubRpcClient } from "@checkstack/test-utils-backend";
import {
  aiAnalyzeAction,
  aiAnalysisArtifactType,
  buildAgentRunContext,
  buildOutputSchema,
  composeSkillSeed,
} from "./ai-action";

const logger = createMockLogger() as Logger;

// ─── composeSkillSeed (skill seeds the blanks; explicit config wins) ───────

describe("composeSkillSeed", () => {
  const skill = {
    systemPrompt: "skill-system",
    promptTemplate: "skill-prompt",
    suggestedOutputFields: [
      { key: "sev", type: "string" as const, description: "severity" },
    ],
  };

  it("uses the skill to fill blank prompt / systemPrompt / outputFields", () => {
    const seed = composeSkillSeed({
      config: { prompt: "", systemPrompt: undefined, outputFields: [] },
      skill,
    });
    expect(seed.prompt).toBe("skill-prompt");
    expect(seed.systemPrompt).toBe("skill-system");
    expect(seed.outputFields).toHaveLength(1);
  });

  it("lets explicit config win over the skill", () => {
    const seed = composeSkillSeed({
      config: {
        prompt: "my prompt",
        systemPrompt: "my system",
        outputFields: [{ key: "x", type: "number", description: "x" }],
      },
      skill,
    });
    expect(seed.prompt).toBe("my prompt");
    expect(seed.systemPrompt).toBe("my system");
    expect(seed.outputFields[0]?.key).toBe("x");
  });

  it("yields an undefined prompt when neither config nor skill provides one", () => {
    const seed = composeSkillSeed({
      config: { prompt: "  ", systemPrompt: undefined, outputFields: [] },
      skill: undefined,
    });
    expect(seed.prompt).toBeUndefined();
    expect(seed.outputFields).toEqual([]);
  });
});

// ─── buildOutputSchema ──────────────────────────────────────────────────

describe("buildOutputSchema", () => {
  it("maps each field type and applies descriptions", () => {
    const schema = buildOutputSchema([
      { key: "summary", type: "string", description: "a summary" },
      { key: "count", type: "number", description: "a count" },
      { key: "urgent", type: "boolean", description: "is urgent" },
      {
        key: "severity",
        type: "enum",
        description: "severity",
        options: ["low", "high"],
      },
    ]);
    const ok = schema.safeParse({
      summary: "x",
      count: 2,
      urgent: true,
      severity: "high",
    });
    expect(ok.success).toBe(true);
    const badEnum = schema.safeParse({
      summary: "x",
      count: 2,
      urgent: true,
      severity: "nope",
    });
    expect(badEnum.success).toBe(false);
  });

  it("degrades an enum with no options to a free string (never throws)", () => {
    const schema = buildOutputSchema([
      { key: "k", type: "enum", description: "d" },
    ]);
    expect(schema.safeParse({ k: "anything" }).success).toBe(true);
  });
});

// ─── buildAgentRunContext ──────────────────────────────────────────────────

describe("buildAgentRunContext", () => {
  it("returns the run context (trigger + artifacts + vars) as data", () => {
    const context = buildAgentRunContext({
      trigger: {
        id: "t1",
        event: "healthcheck.system_degraded",
        actor: { type: "system", id: "system" },
        payload: { systemId: "sys-1", newStatus: "unhealthy" },
      },
      artifacts: {},
      vars: {},
    });
    expect(JSON.stringify(context)).toContain("sys-1");
    expect(Object.keys(context).sort()).toEqual(["artifacts", "trigger", "vars"]);
  });

  it("returns an empty object without a scope", () => {
    expect(buildAgentRunContext(undefined)).toEqual({});
  });
});

// ─── aiAnalyzeAction.execute ────────────────────────────────────────────

const baseCtx = {
  runId: "run-1",
  automationId: "auto-1",
  contextKey: null,
  consumedArtifacts: {},
  logger,
  rpcClient: createMockRpcClient(),
  scope: undefined,
};

const baseConfig = {
  connectionId: "conn-1",
  prompt: "Analyze and act",
  outputFields: [],
};

/** A getService that returns a fake auth client + a spy runner. */
function makeGetService(opts: {
  enriched: { id: string; name: string; roles: string[]; accessRules: string[]; teamIds: string[] } | null;
  runner: (input: AgentTaskInput) => Promise<{ text: string; object?: unknown; toolCalls: { tool: string; ok: boolean }[] }>;
}) {
  const enrichMock = mock(async () => opts.enriched);
  const getService = (async <T>(ref: { id: string }): Promise<T> => {
    if (ref.id === coreServices.rpcClient.id) {
      return {
        forPlugin: () => ({ enrichApplicationPrincipal: enrichMock }),
      } as unknown as T;
    }
    if (ref.id === aiAgentRunnerRef.id) {
      return opts.runner as unknown as T;
    }
    throw new Error(`unexpected service ref ${ref.id}`);
  }) as <T>(ref: { id: string; T: T; toString(): string }) => Promise<T>;
  return { getService, enrichMock };
}

describe("aiAnalyzeAction", () => {
  it("is an AI-category action that produces the analysis artifact", () => {
    expect(aiAnalyzeAction.id).toBe("ai_analyze");
    // UNqualified local id — the action registry qualifies it to
    // `automation.analysis` (matching the artifact type). Pre-qualifying here
    // would double-prefix to `automation.automation.analysis`.
    expect(aiAnalyzeAction.produces).toBe(aiAnalysisArtifactType);
  });

  it("fails clearly when the automation has no service account", async () => {
    const { getService } = makeGetService({
      enriched: { id: "a", name: "A", roles: [], accessRules: [], teamIds: [] },
      runner: async () => ({ text: "", toolCalls: [] }),
    });
    const result = await aiAnalyzeAction.execute({
      ...baseCtx,
      getService,
      runAs: null,
      config: baseConfig as never,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/service account|runAs/i);
  });

  it("runs the agent as the enriched runAs principal and returns the artifact", async () => {
    let received: AgentTaskInput | undefined;
    const runner = mock(async (input: AgentTaskInput) => {
      received = input;
      return {
        text: "Root cause: bad deploy.",
        object: { severity: "high" },
        toolCalls: [{ tool: "incident.create", ok: true }],
      };
    });
    const { getService } = makeGetService({
      enriched: {
        id: "svc-1",
        name: "Incident Bot",
        roles: ["incident-responder"],
        accessRules: ["incident.incident.manage"],
        teamIds: ["team-9"],
      },
      runner,
    });

    const result = await aiAnalyzeAction.execute({
      ...baseCtx,
      getService,
      runAs: "svc-1",
      config: {
        connectionId: "conn-1",
        prompt: "Analyze the failure and open an incident",
        outputFields: [
          { key: "severity", type: "enum", description: "sev", options: ["low", "high"] },
        ],
      } as never,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = result.artifact as {
      summary: string;
      data: unknown;
      toolCalls: { tool: string; ok: boolean }[];
    };
    expect(artifact.summary).toContain("Root cause");
    expect(artifact.data).toEqual({ severity: "high" });
    expect(artifact.toolCalls).toEqual([{ tool: "incident.create", ok: true }]);

    // The runner ran as the enriched runAs principal, with the run's client,
    // and an output schema built from the author's fields.
    expect(received?.principal).toEqual({
      type: "application",
      id: "svc-1",
      name: "Incident Bot",
      roles: ["incident-responder"],
      accessRules: ["incident.incident.manage"],
      teamIds: ["team-9"],
    });
    expect(received?.rpcClient).toBe(baseCtx.rpcClient);
    expect(received?.connectionId).toBe("conn-1");
    expect(received?.outputSchema).toBeInstanceOf(z.ZodType);
  });

  it("fails clearly when the service account cannot be resolved", async () => {
    const { getService } = makeGetService({
      enriched: null,
      runner: async () => ({ text: "", toolCalls: [] }),
    });
    const result = await aiAnalyzeAction.execute({
      ...baseCtx,
      getService,
      runAs: "ghost",
      config: baseConfig as never,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/could not be resolved|ghost/i);
  });
});

describe("aiAnalyzeAction.dryRun", () => {
  const connection = (providerId: string) => ({
    id: "conn-1",
    providerId,
    name: "Main LLM",
    configPreview: {},
  });
  const rpcWith = (conn: unknown) =>
    stubRpcClient({
      forPlugin: () => ({
        getConnection: async () => {
          if (!conn) throw new Error("not found");
          return conn;
        },
      }),
    });
  const providerId = "ai.openai-compatible";
  const ctx = (over: { conn?: unknown; runAs?: string | null; config?: object }) => ({
    ...baseCtx,
    runAs: over.runAs === undefined ? "svc-1" : over.runAs,
    rpcClient: rpcWith(over.conn === undefined ? connection(providerId) : over.conn),
    getService: (async () => {
      throw new Error("no services expected");
    }) as never,
    config: { ...baseConfig, ...over.config } as never,
  });

  it("shows the prompt and context without calling the model", async () => {
    const runner = mock(async () => ({ text: "x", toolCalls: [] }));
    const { getService } = makeGetService({ enriched: null, runner });
    const result = await aiAnalyzeAction.dryRun!({
      ...ctx({}),
      getService,
      scope: {
        trigger: { id: "t", event: "e", actor: { type: "system" }, payload: { a: 1 } },
        artifacts: {},
        vars: {},
      } as never,
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun?.payload).toMatchObject({
      connectionId: "conn-1",
      prompt: "Analyze and act",
      maxSteps: 12,
      untrustedContext: { trigger: { payload: { a: 1 } } },
    });
    expect(runner).not.toHaveBeenCalled();
  });

  it("reports a missing service account, connection and prompt together", async () => {
    const result = await aiAnalyzeAction.dryRun!(
      ctx({ conn: null, runAs: null, config: { prompt: "" } }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("service account");
    expect(result.error).toContain("AI connection conn-1");
    expect(result.error).toContain("needs a prompt");
  });

  it("rejects a connection of another provider", async () => {
    const result = await aiAnalyzeAction.dryRun!(
      ctx({ conn: connection("jira.jira") }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not an OpenAI-compatible");
  });
});


/**
 * The fields of an action's served config JSON Schema that carry no `x-help`
 * with a summary. The form and AI agents both read the served schema.
 */
function fieldsWithoutHelp({
  schema,
  fields,
}: {
  schema: unknown;
  fields: string[];
}): string[] {
  const json = toJsonSchema(schema as never) as {
    properties: Record<string, Record<string, unknown>>;
  };
  return fields.filter((field) => {
    const help = json.properties[field]?.["x-help"] as
      | { summary?: unknown }
      | undefined;
    return typeof help?.summary !== "string" || help.summary.length === 0;
  });
}

describe("AI analysis action config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const cases = [
      { schema: aiAnalyzeAction.config.schema, fields: ["connectionId", "model", "skillId", "prompt", "systemPrompt", "maxSteps", "outputFields"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});

describe("ai_analyze permission", () => {
  it("asks the service account for the permission to use the assistant", () => {
    expect(aiAnalyzeAction.requiredAccessRules?.map((rule) => rule.qualifiedId)).toEqual([
      "ai.chat.read",
    ]);
  });
});
