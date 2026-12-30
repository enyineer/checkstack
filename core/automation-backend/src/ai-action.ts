/**
 * The "AI analysis" automation action.
 *
 * Runs a bounded AI agent on the automation's run context (trigger payload +
 * upstream artifacts). The agent can investigate and act through the SAME tools
 * the chat assistant uses - but as the automation's `runAs` SERVICE ACCOUNT, so
 * it can never exceed that identity's permissions. It optionally produces a
 * structured, author-defined artifact (e.g. a "severity" field) that downstream
 * actions can consume and branch on.
 *
 * The agent loop itself lives in `@checkstack/ai-backend` (the AI platform) and
 * is consumed here via the `aiAgentRunnerRef` service - automation-backend
 * already depends on ai-backend, so this is a one-directional consumer.
 */
import { defineAction, defineArtifactType } from "@checkstack/automation-backend-api";
import { z } from "zod";
import { coreServices, type AuthUser } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  Versioned,
  configNumber,
  configString,
  withConfigMeta,
  APP_DOC_SLUGS,
  docsPath,
} from "@checkstack/common";
import { aiAgentRunnerRef, aiSkillResolverRef } from "@checkstack/ai-backend-api";
import {
  pluginMetadata as aiPluginMetadata,
  aiAccess,
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
  type AiSkill,
} from "@checkstack/ai-common";
import { AuthApi } from "@checkstack/auth-common";
import { IntegrationApi } from "@checkstack/integration-common";

import type { ActionRunScope } from "@checkstack/automation-backend-api";
import { dryRunPlan, dryRunProblems } from "@checkstack/automation-backend-api";

/**
 * Fully-qualified id of the OpenAI-compatible integration provider (owned by
 * ai-backend). Setting it as the action's `connectionProviderId` lets the
 * automation editor render a connection picker for the `connectionId` field
 * (bridged to `listConnections` via the `"connectionOptions"` resolver).
 */
const AI_CONNECTION_PROVIDER_ID = `${aiPluginMetadata.pluginId}.${OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID}` as const;

// ─── Config ──────────────────────────────────────────────────────────────

const outputFieldSchema = z.object({
  key: configString({
    "x-help": {
      summary: "The name later steps use to read this value.",
      details:
        "Use letters, digits and underscores. A later step reads it as artifacts.<actionId>.analysis.data.<key>, so give this action an id too.",
      example: "severity",
    },
  })
    .min(1)
    .max(100)
    .describe("Artifact field name (a downstream action reads it by this key)"),
  type: z
    .enum(["string", "number", "boolean", "enum"])
    .describe("Field type the AI must produce"),
  description: configString({
    "x-help": {
      summary: "Tells the AI what to put in this field.",
      details:
        "The AI only sees this text, so name the scale or rule it should use. Vague descriptions give inconsistent values that are hard to branch on.",
      example: "Impact on customers: low, medium or high",
    },
  })
    .min(1)
    .max(1000)
    .describe("What this field means - guides the AI"),
  options: withConfigMeta(
    {
      schema: z.array(z.string().max(200).describe("An allowed value")),
      meta: {
        "x-help": {
          summary: "The only values the AI may return for an enum field.",
          details:
            "Only used when the type is enum. Add one row per value, for example low, medium and high, and compare against these exact strings in later conditions.",
        },
      },
    },
  )
    .max(100)
    .optional()
    .describe("Allowed values when type is 'enum'"),
});

export type AiOutputField = z.infer<typeof outputFieldSchema>;

const aiActionConfigSchema = z.object({
  // `connectionOptions` is the editor convention: combined with the action's
  // `connectionProviderId`, the editor renders a connection picker populated
  // from `listConnections` for that provider.
  connectionId: configString({
    "x-options-resolver": "connectionOptions",
    "x-help": {
      summary: "The AI connection that answers this step.",
      details:
        "Only OpenAI-compatible connections are listed. Create one under Settings first; the API key stays in the connection, not in the automation.",
      docsPath: docsPath({ slug: APP_DOC_SLUGS.integrations }),
    },
  })
    .min(1)
    .max(200)
    .meta({ title: "AI connection" })
    .describe("Who runs the analysis."),
  model: configString({
    "x-help": {
      summary: "Use a different model than the connection's default.",
      details:
        "Type the model name exactly as your provider spells it. Leave it empty to use the connection's default model.",
      example: "gpt-4o-mini",
    },
  })
    .max(200)
    .optional()
    .meta({ title: "Model" })
    .describe("Leave empty for the default model of the connection."),
  /**
   * Optional reusable "skill" (a curated prompt template). When set, it seeds
   * the system prompt, the prompt (if `prompt` is left blank), and the output
   * fields (if none are set). Explicit `prompt` / `systemPrompt` / `outputFields`
   * always win over the skill.
   */
  // `aiSkillOptions` renders a real skill dropdown in the editor. It is NOT
  // connection-scoped (no `x-depends-on`): the automation editor resolves it
  // directly via `listSkills` (see `useActionOptionResolvers`), and the AI
  // provider's `getConnectionOptions` serves the same list for the
  // chat-assistant's `resolveActionOptions` path.
  skillId: configString({
    "x-options-resolver": "aiSkillOptions",
    "x-options-style": "catalog",
    "x-help": {
      summary: "Start from a saved AI skill instead of writing the prompt yourself.",
      details:
        "The skill fills the prompt, the system prompt and the output fields you leave empty. Anything you fill in here wins over the skill.",
    },
  })
    .max(200)
    .optional()
    .meta({ title: "Skill" })
    .describe("A ready-made prompt to start from."),
  prompt: configString({
    "x-help": {
      summary: "The task for the AI, in plain words.",
      details:
        "The event data and earlier steps' results are added for you, so describe the goal and the expected answer rather than pasting data. {{ }} templates work if you want to point at one value.",
      example: "Find the likely cause of {{ trigger.payload.title }} and rate the customer impact.",
    },
  })
    .max(50_000)
    .optional()
    .describe(
      "What the AI should do. The event data and the results of earlier steps are appended automatically. May be left blank when a skill supplies a starter prompt.",
    ),
  systemPrompt: configString({
    "x-help": {
      summary: "Replaces the agent's standing instructions.",
      details:
        "Most automations do not need it. Use it to set a tone or hard rules, for example never to change anything, and keep the task itself in the prompt.",
      example: "You are a cautious on-call assistant. Only read data; never change anything.",
    },
  })
    .max(50_000)
    .optional()
    .describe("Optional system-prompt override for the agent"),
  maxSteps: configNumber({
    "x-help": {
      summary: "How many rounds of tool calls the AI may make before it must answer.",
      details:
        "Each round can read or change data. Lower it to limit cost and runtime; raise it for investigations that need many lookups.",
      example: "6",
    },
  })
    .int()
    .min(1)
    .max(30)
    .optional()
    .meta({ title: "Rounds at most" })
    .describe("Leave empty for 12."),
  outputFields: withConfigMeta({
    schema: z.array(outputFieldSchema).max(20),
    meta: {
      "x-help": {
        summary: "Structured values the AI must return, so later steps can branch on them.",
        details:
          "Without fields the step only produces a free-text summary. With them, read each value as artifacts.<actionId>.analysis.data.<key>.",
        example: "artifacts.triage.analysis.data.severity == \"high\"",
      },
    },
  })
    .default([])
    .describe(
      "Optional structured output fields. When set, the AI fills them and they become the action's artifact.",
    ),
});

export type AiActionConfig = z.infer<typeof aiActionConfigSchema>;

// ─── Artifact ──────────────────────────────────────────────────────────────

const aiAnalysisArtifactSchema = z.object({
  /** The agent's free-text result. */
  summary: z.string(),
  /** The author-defined structured object (null when no outputFields set). */
  data: z.unknown(),
  /** Per-tool-call outcomes for run-detail visibility. */
  toolCalls: z.array(z.object({ tool: z.string(), ok: z.boolean() })),
});

export const aiAnalysisArtifactType = defineArtifactType({
  id: "analysis",
  label: "AI analysis",
  description:
    "Result of an `ai_analyze` action: a summary plus the author-defined structured fields and the tools the agent used",
  schema: aiAnalysisArtifactSchema,
});

// ─── Helpers ─────────────────────────────────────────────────────────────

/**
 * Build a zod object schema from the action's author-defined output fields, to
 * drive the agent's structured-output pass. An `enum` field with no options
 * degrades to a free string (the editor should require options, but we never
 * throw at run time over a misconfigured field).
 */
export function buildOutputSchema(fields: AiOutputField[]): z.ZodType {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of fields) {
    let fieldSchema: z.ZodTypeAny;
    switch (field.type) {
      case "number": {
        fieldSchema = z.number();
        break;
      }
      case "boolean": {
        fieldSchema = z.boolean();
        break;
      }
      case "enum": {
        // Dynamic enum from runtime config: zod needs a non-empty tuple type
        // here, which a runtime `string[]` cannot express; the values are
        // validated by zod at parse time regardless. This is the one
        // unavoidable cast (a config-driven enum). No options -> free string.
        fieldSchema =
          field.options && field.options.length > 0
            ? z.enum(field.options as [string, ...string[]])
            : z.string();
        break;
      }
      default: {
        fieldSchema = z.string();
        break;
      }
    }
    shape[field.key] = fieldSchema.describe(field.description);
  }
  return z.object(shape);
}

/**
 * Resolve the effective prompt / system prompt / output fields for a run,
 * letting an optional skill fill the blanks. Explicit config ALWAYS wins:
 *   - `prompt`: explicit non-empty `config.prompt`, else the skill's starter.
 *   - `systemPrompt`: explicit `config.systemPrompt`, else the skill's.
 *   - `outputFields`: explicit fields when any, else the skill's suggestions.
 * Pure + unit-tested; the action wires it to the run context.
 */
export function composeSkillSeed({
  config,
  skill,
}: {
  config: Pick<AiActionConfig, "prompt" | "systemPrompt" | "outputFields">;
  skill?: {
    systemPrompt?: string;
    promptTemplate?: string;
    suggestedOutputFields?: AiOutputField[];
  };
}): {
  prompt: string | undefined;
  systemPrompt: string | undefined;
  outputFields: AiOutputField[];
} {
  const prompt =
    config.prompt && config.prompt.trim().length > 0
      ? config.prompt
      : skill?.promptTemplate;
  const outputFields =
    config.outputFields.length > 0
      ? config.outputFields
      : (skill?.suggestedOutputFields ?? []);
  return {
    prompt,
    systemPrompt: config.systemPrompt ?? skill?.systemPrompt,
    outputFields,
  };
}

/**
 * The run context handed to the agent (trigger + upstream artifacts + vars).
 * It is passed to the runner as `untrustedContext`, NOT concatenated into the
 * prompt: trigger payloads carry text written by other users or by monitored
 * endpoints, so the runner renders it as a delimited data block the model is
 * told never to take instructions from.
 */
export function buildAgentRunContext(
  scope: ActionRunScope | undefined,
): Record<string, unknown> {
  return scope
    ? { trigger: scope.trigger, artifacts: scope.artifacts, vars: scope.vars }
    : {};
}

// ─── Action ──────────────────────────────────────────────────────────────

export const aiAnalyzeAction = defineAction({
  id: "ai_analyze",
  label: "AI analysis",
  description:
    "An AI looks at what happened, can read data and make changes with the automation's own account, and passes its answer to later steps.",
  category: "AI",
  icon: "Sparkles",
  connectionProviderId: AI_CONNECTION_PROVIDER_ID,
  // The step spends the model connection, so the account needs the permission
  // a person needs to use the assistant.
  requiredAccessRules: [aiAccess.chatUse],
  config: new Versioned({ version: 1, schema: aiActionConfigSchema }),
  // The action registry qualifies `produces` with the owning plugin id, so this
  // is the UNqualified local id (matching the artifact type's `id: "analysis"`).
  // It must NOT be pre-qualified — "automation.analysis" here would be
  // re-qualified to "automation.automation.analysis", which then exposes the
  // artifact in scope under that double-prefixed key and breaks the documented
  // reference `artifacts.<actionId>.analysis.data.<field>`.
  produces: aiAnalysisArtifactType,
  // Never calls the model (an outbound request that costs money and lets the
  // agent act through tools). It validates the service account, the AI
  // connection and the skill, and shows the prompt, the output fields and the
  // run context the agent WOULD receive.
  dryRun: async ({ config, scope, rpcClient, getService, runAs }) => {
    const problems: string[] = [];
    if (!runAs) {
      problems.push(
        "The AI action requires the automation to have a service account (runAs).",
      );
    }
    const connection = await rpcClient
      .forPlugin(IntegrationApi)
      .getConnection({ id: config.connectionId })
      .catch(() => null);
    if (!connection) {
      problems.push(
        `AI connection ${config.connectionId} was not found or the service account may not read it.`,
      );
    } else if (connection.providerId !== AI_CONNECTION_PROVIDER_ID) {
      problems.push(
        `Connection "${connection.name}" is not an OpenAI-compatible AI connection (provider ${connection.providerId}).`,
      );
    }
    let skill: AiSkill | undefined;
    if (config.skillId) {
      const skillResolver = await getService(aiSkillResolverRef);
      skill = await skillResolver.resolve(config.skillId);
      if (!skill) {
        problems.push(`AI skill "${config.skillId}" was not found.`);
      }
    }
    const seed = composeSkillSeed({ config, skill });
    if (!seed.prompt) {
      problems.push(
        "The AI action needs a prompt: set `prompt`, or choose a skill that provides a starter prompt.",
      );
    }
    if (problems.length > 0) return dryRunProblems({ problems });
    return dryRunPlan({
      summary: `Would run an AI agent on connection "${connection?.name}" (up to ${config.maxSteps ?? 12} tool rounds) as service account ${runAs}. The model was not called.`,
      payload: {
        connectionId: config.connectionId,
        model: config.model ?? "(connection default)",
        maxSteps: config.maxSteps ?? 12,
        systemPrompt: seed.systemPrompt ?? "(default)",
        prompt: seed.prompt,
        outputFields: seed.outputFields,
        untrustedContext: buildAgentRunContext(scope),
      },
    });
  },
  execute: async ({ config, scope, logger, rpcClient, getService, runAs }) => {
    if (!runAs) {
      return {
        ok: false,
        error:
          "The AI action requires the automation to have a service account (runAs).",
      };
    }

    try {
      // Resolve the run's PRINCIPAL (rules + teams) so the agent runner offers
      // exactly the tools this service account may use. Enrichment is a trusted
      // S2S read of the app's own rules - distinct from the bounded `rpcClient`
      // the agent actually executes tools with.
      const serviceClient = await getService(coreServices.rpcClient);
      const enriched = await serviceClient
        .forPlugin(AuthApi)
        .enrichApplicationPrincipal({ applicationId: runAs });
      if (!enriched) {
        return {
          ok: false,
          error: `Service account "${runAs}" could not be resolved.`,
        };
      }
      const principal: AuthUser = {
        type: "application",
        id: enriched.id,
        name: enriched.name,
        roles: enriched.roles,
        accessRules: enriched.accessRules,
        teamIds: enriched.teamIds,
      };

      // Optionally seed from a reusable skill. Explicit config always wins;
      // the skill fills in the blanks. A missing/unknown skill id is a warning,
      // not a failure.
      let skill: AiSkill | undefined;
      if (config.skillId) {
        const skillResolver = await getService(aiSkillResolverRef);
        skill = await skillResolver.resolve(config.skillId);
        if (!skill) {
          logger.warn(
            `ai_analyze: skill "${config.skillId}" not found; ignoring it.`,
          );
        }
      }
      const seed = composeSkillSeed({ config, skill });
      if (!seed.prompt) {
        return {
          ok: false,
          error:
            "The AI action needs a prompt: set `prompt`, or choose a skill that provides a starter prompt.",
        };
      }

      const runner = await getService(aiAgentRunnerRef);
      const outputSchema =
        seed.outputFields.length > 0
          ? buildOutputSchema(seed.outputFields)
          : undefined;

      const result = await runner({
        principal,
        rpcClient,
        connectionId: config.connectionId,
        model: config.model,
        systemPrompt: seed.systemPrompt,
        prompt: seed.prompt,
        untrustedContext: buildAgentRunContext(scope),
        outputSchema,
        maxSteps: config.maxSteps,
      });

      const usedTools = result.toolCalls.map((c) => c.tool).join(", ") || "none";
      logger.info(
        `ai_analyze: ${result.toolCalls.length} tool call(s) [${usedTools}]`,
      );

      return {
        ok: true,
        artifact: {
          summary: result.text,
          data: result.object ?? null,
          toolCalls: result.toolCalls,
        },
      };
    } catch (error) {
      const message = extractErrorMessage(error);
      logger.error(`ai_analyze failed: ${message}`);
      return { ok: false, error: message };
    }
  },
});
