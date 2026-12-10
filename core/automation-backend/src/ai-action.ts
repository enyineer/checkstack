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
import { defineArtifactType } from "./action-types";
import { z } from "zod";
import {
  Versioned,
  coreServices,
  configString,
  type AuthUser,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import { aiAgentRunnerRef, aiSkillResolverRef } from "@checkstack/ai-backend";
import {
  pluginMetadata as aiPluginMetadata,
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
  type AiSkill,
} from "@checkstack/ai-common";
import { AuthApi } from "@checkstack/auth-common";
import { IntegrationApi } from "@checkstack/integration-common";

import type { ActionDefinition, ActionRunScope } from "./action-types";
import { dryRunPlan, dryRunProblems } from "./dry-run";

/**
 * Fully-qualified id of the OpenAI-compatible integration provider (owned by
 * ai-backend). Setting it as the action's `connectionProviderId` lets the
 * automation editor render a connection picker for the `connectionId` field
 * (bridged to `listConnections` via the `"connectionOptions"` resolver).
 */
const AI_CONNECTION_PROVIDER_ID = `${aiPluginMetadata.pluginId}.${OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID}` as const;

// ─── Config ──────────────────────────────────────────────────────────────

const outputFieldSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(100)
    .describe("Artifact field name (a downstream action reads it by this key)"),
  type: z
    .enum(["string", "number", "boolean", "enum"])
    .describe("Field type the AI must produce"),
  description: z
    .string()
    .min(1)
    .max(1000)
    .describe("What this field means - guides the AI"),
  options: z
    .array(z.string().max(200).describe("An allowed value"))
    .max(100)
    .optional()
    .describe("Allowed values when type is 'enum'"),
});

export type AiOutputField = z.infer<typeof outputFieldSchema>;

const aiActionConfigSchema = z.object({
  // `connectionOptions` is the editor convention: combined with the action's
  // `connectionProviderId`, the editor renders a connection picker populated
  // from `listConnections` for that provider.
  connectionId: configString({ "x-options-resolver": "connectionOptions" })
    .min(1)
    .max(200)
    .describe("AI integration connection (OpenAI-compatible) to use"),
  model: z
    .string()
    .max(200)
    .optional()
    .describe("Model override; defaults to the connection's default model"),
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
  })
    .max(200)
    .optional()
    .describe("Optional AI skill (reusable prompt) to seed this action from"),
  prompt: z
    .string()
    .max(50_000)
    .optional()
    .describe(
      "What the AI should do. The automation's trigger payload and upstream artifacts are appended automatically. May be left blank when a skill supplies a starter prompt.",
    ),
  systemPrompt: z
    .string()
    .max(50_000)
    .optional()
    .describe("Optional system-prompt override for the agent"),
  maxSteps: z
    .number()
    .int()
    .min(1)
    .max(30)
    .optional()
    .describe("Max tool-call rounds (defaults to 12)"),
  outputFields: z
    .array(outputFieldSchema)
    .max(20)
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

export type AiAnalysisArtifact = z.infer<typeof aiAnalysisArtifactSchema>;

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

export const aiAnalyzeAction: ActionDefinition<
  AiActionConfig,
  AiAnalysisArtifact
> = {
  id: "ai_analyze",
  label: "AI analysis",
  description:
    "Run an AI agent on the automation context. It can investigate and act through tools as the automation's service account, and optionally produce structured output for later actions.",
  category: "AI",
  icon: "Sparkles",
  connectionProviderId: AI_CONNECTION_PROVIDER_ID,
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
        success: false,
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
          success: false,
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
          success: false,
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
        success: true,
        artifact: {
          summary: result.text,
          data: result.object ?? null,
          toolCalls: result.toolCalls,
        },
      };
    } catch (error) {
      const message = extractErrorMessage(error);
      logger.error(`ai_analyze failed: ${message}`);
      return { success: false, error: message };
    }
  },
};
