import { z } from "zod";
import { boundedFetch } from "@checkstack/backend-api";
import {
  defineForm,
  extractErrorMessage,
  field,
  type ConnectionTestOutcome,
  Versioned,
  configString,
  secret,
  configNumber,
  configBoolean,
} from "@checkstack/common";
import type { IntegrationProvider } from "@checkstack/integration-backend-api";
import {
  AI_MODEL_FAMILIES,
  OPENAI_COMPATIBLE_DEFAULT_BASE_URL,
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
  type OpenAiCompatibleConnection,
} from "@checkstack/ai-common";
import type { AiSkillResolver } from "@checkstack/ai-backend-api";

/**
 * Connection schema for an OpenAI-compatible LLM provider (OpenAI, Azure,
 * OpenRouter, Ollama, vLLM, LM Studio, ...). Model choice lives on the
 * connection (decision §14.6): `defaultModel` is required, `availableModels`
 * optionally constrains the Phase 4 chat model picker.
 *
 * `apiKey` is marked `x-secret`, so the integration platform stores it in the
 * Secrets Vault and redacts it from every UI / DTO response — the credential
 * never leaves the backend.
 */
/**
 * Normalize the raw `spendCap` input before validation. A spend cap is OPTIONAL
 * (absent = unlimited), and the schema-driven connection form always renders the
 * nested `tokenBudget` / `windowMinutes` fields, so leaving them blank submits a
 * PRESENT-but-empty object (empty strings / `undefined`) rather than omitting
 * `spendCap`. Treat any such empty/incomplete cap as "no cap" so an operator can
 * save a connection without configuring a budget: if either bound is unset or
 * blank, the whole cap collapses to `undefined` (unlimited). A fully-specified
 * cap passes through untouched for the object schema to validate.
 */
function normalizeSpendCap(value: unknown): unknown {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    const cap = value as Record<string, unknown>;
    const isBlank = (field: unknown): boolean =>
      field === undefined || field === null || field === "";
    if (isBlank(cap.tokenBudget) || isBlank(cap.windowMinutes)) {
      return undefined;
    }
  }
  return value;
}

export const OpenAiCompatibleConnectionSchema = defineForm(
  z.object({
    baseUrl: field.ui(
      configString({ "x-destination": true })
        .url()
        .max(2048)
        .default(OPENAI_COMPATIBLE_DEFAULT_BASE_URL),
      {
        label: "Server address",
        description:
          "The address of the AI service, for example https://api.openai.com/v1. Any service that works like OpenAI works here, such as Azure, OpenRouter, Ollama or LM Studio.",
        section: "service",
      },
    ),
    apiKey: field.ui(secret({ id: "apiKey" }).max(4096), {
      label: "API key",
      description: "The key your AI service gave you. It is stored encrypted and never shown again.",
      section: "service",
    }),
    defaultModel: field.ui(configString({}).min(1).max(200), {
      label: "Model",
      description: "The model to use unless someone picks another, for example gpt-4o-mini.",
      section: "service",
    }),
    availableModels: field.ui(
      z
        .array(z.string().min(1).max(200).describe("Model name"))
        .max(500)
        .optional(),
      {
        label: "Models people can pick",
        description: "Leave empty to let people use any model the service offers.",
        section: "service",
        advanced: true,
      },
    ),
    contextWindowTokens: field.ui(
      configNumber({}).int().min(1).max(100_000_000).optional(),
      {
        label: "Conversation length limit",
        description:
          "How much text the model can read at once, in tokens (for example 128000). When a conversation gets close, older messages are condensed. Leave blank to use a safe default.",
        section: "service",
        advanced: true,
      },
    ),
    modelFamily: field
      .enum(AI_MODEL_FAMILIES, {
        label: "Kind of model",
        description:
          "Which kind of model sits behind this address. Leave blank if you are not sure. Anthropic features such as thinking and prompt caching need an address that passes them through.",
        section: "service",
        advanced: true,
        labels: {
          anthropic: { label: "Anthropic", description: "Claude models behind the gateway" },
          openai: { label: "OpenAI", description: "GPT and o-series models" },
          generic: { label: "Other", description: "Any other OpenAI-compatible model" },
        },
      })
      .optional(),
    disableTopicalClassifier: field.ui(configBoolean({}).optional(), {
      label: "Skip the on-topic check",
      description:
        "Skips a quick extra request that checks a first message is about Checkstack. A capable model already declines off-topic requests, so you can skip it to save a call. Leave off for smaller models.",
      section: "service",
      advanced: true,
    }),
    spendCap: field.ui(
      z.preprocess(
        normalizeSpendCap,
        z
          .object({
            tokenBudget: field.ui(
              configNumber({}).int().min(1).max(1_000_000_000_000),
              {
                label: "Tokens per person",
                description:
                  "The most tokens (input and output together) one person can use in the window before chat is refused.",
              },
            ),
            windowMinutes: field.duration({
              label: "Window",
              description: "How long the token limit lasts before it starts over.",
              storedAs: "min",
              integer: true,
              presets: ["1h", "1d", "7d", "30d"],
              min: "1min",
              max: "365d",
            }),
          })
          .optional(),
      ),
      {
        label: "Spending limit",
        description:
          "Leave both fields blank for no limit. The limit is shared across all servers.",
        section: "limits",
      },
    ),
  }),
  {
    sections: [
      { id: "service", title: "AI service" },
      { id: "limits", title: "Limits" },
    ],
  },
).schema satisfies z.ZodType<OpenAiCompatibleConnection>;

/**
 * The OpenAI-compatible integration provider. Registering it through
 * `integrationProviderExtensionPoint` makes it appear in the generic
 * Connections settings UI (rendered from `connectionSchema` via `DynamicForm`),
 * exactly like every other integration provider — no AI-specific Settings page
 * is required for credential management.
 */
export function createOpenAiCompatibleProvider({
  skillResolver,
}: {
  /**
   * Optional skill resolver. When present, the provider serves the
   * `aiSkillOptions` dropdown for the `ai_analyze` action's `skillId` field so
   * the automation editor renders a real skill picker (not a raw text input).
   */
  skillResolver?: AiSkillResolver;
} = {}): IntegrationProvider<OpenAiCompatibleConnection> {
  return {
    id: OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
    label: "OpenAI-compatible",
    description:
      "Use OpenAI, Azure, OpenRouter or a model on your own server for the assistant and AI steps",
    icon: "Sparkles",
    usedBy: "The assistant, automations and voice calls",
    config: new Versioned({
      version: 1,
      schema: OpenAiCompatibleConnectionSchema,
    }),
    documentation: {
      setupGuide: `
## OpenAI-compatible provider

Configure credentials for any OpenAI-compatible chat-completions endpoint.

1. Set the base URL (defaults to \`https://api.openai.com/v1\`). For other
   providers use their base URL, e.g. \`https://openrouter.ai/api/v1\` or a
   local \`http://localhost:11434/v1\` for Ollama.
2. Paste an API key. It is stored in the Secrets Vault and never returned to
   the browser.
3. Set a default model id (for example \`gpt-4o-mini\`). Optionally add an
   allowlist of selectable models.
      `.trim(),
    },
    async testConnection({
      config,
    }: {
      config: OpenAiCompatibleConnection;
    }): Promise<ConnectionTestOutcome> {
      try {
        // Strip trailing slashes without a backtracking-prone regex
        // (`/\/+$/` is O(n^2) on inputs like "////...x" - CodeQL js/polynomial-redos).
        let base = config.baseUrl;
        while (base.endsWith("/")) base = base.slice(0, -1);
        const response = await boundedFetch(`${base}/models`, {
          headers: { authorization: `Bearer ${config.apiKey}` },
        });
        if (!response.ok) {
          return {
            ok: false,
            message: `Provider returned ${response.status} ${response.statusText}`,
          };
        }
        return { ok: true, message: "Connection successful" };
      } catch (error) {
        return {
          ok: false,
          message: `Failed to reach provider: ${extractErrorMessage(error)}`,
        };
      }
    },
    /**
     * Dropdown options for the `ai_analyze` action's resolver-backed fields.
     * `aiSkillOptions` lists the skills targeting the analyze action (builtin +
     * global user skills); the `connectionId` is intentionally ignored - skills
     * are not connection-scoped.
     */
    async getConnectionOptions({ resolverName }) {
      if (resolverName === "aiSkillOptions" && skillResolver) {
        const skills = await skillResolver.list("ai_analyze");
        return skills.map((skill) => ({ value: skill.id, label: skill.name }));
      }
      return [];
    },
  };
}