/**
 * Headless AI agent runner.
 *
 * The chat agent loop is HTTP/streaming/conversation-coupled. This is the
 * transport-agnostic core for running ONE bounded agent task with no human in
 * the loop - the engine behind the automation "AI Action". It is exposed as a
 * service ({@link aiAgentRunnerRef}) so `automation-backend` (which already
 * depends on `ai-backend`) can drive it without ai-backend depending on
 * automation-backend.
 *
 * Security: the runner resolves the allowed tools for the supplied PRINCIPAL
 * (the automation's `runAs` service account) and executes them through the
 * supplied `rpcClient` (bound to that same principal), so every call is
 * authorized exactly as that bounded identity. Destructive tools are NEVER
 * offered (no human to confirm), matching the chat invariant.
 *
 * Tools: every read and mutate tool the principal may call over the
 * `automation` transport - hand-authored tools and contract-projected ones
 * alike - run through the shared executor (`tool-executor.ts`) with the
 * principal's own client, so handler-side authz applies. Destructive tools are
 * never offered, and a mutate call whose input is handled like a destructive one
 * is refused. Only core tools are offered at first; the agent discovers the
 * rest through `ai.findTools`, exactly as in chat. Mutating tools auto-apply
 * (executed directly via the principal's client); the propose/apply token gate
 * is a chat human gate, intentionally bypassed here (the run is unattended and
 * bounded by the principal).
 *
 * Cost controls: an unattended run spends tokens for nobody at a keyboard, so
 * it is metered exactly like chat and the call assistant. The connection's
 * per-principal spend cap is enforced before the run, the tokens it used are
 * written to the shared `ai_spend` ledger (also when the run fails or is cut
 * off), and every tool call counts against the per-principal tool budget (a
 * breach ends the whole run). The three limits are REQUIRED dependencies, so a
 * caller that leaves one out does not compile (`metering-guard.test.ts`).
 */
import {
  tool as aiTool,
  stepCountIs,
  generateText,
  generateObject,
  NoObjectGeneratedError,
  type Tool,
  type LanguageModel,
  type LanguageModelUsage,
} from "ai";
import { z } from "zod";
import { toModelSchema } from "./chat/model-schema";
import {
  buildDateTimeContext,
  buildHeadlessSystemPrompt,
} from "./chat/system-prompt";
import type { AuthUser } from "@checkstack/backend-api";
import type {
  AgentTaskToolCall,
  AiAgentRunner,
} from "@checkstack/ai-backend-api";
import type {
  OpenAiCompatibleConnection,
  AiToolEffect,
} from "@checkstack/ai-common";
import {
  aiCallEffect,
  extractErrorMessage,
  toJsonSchema,
} from "@checkstack/common";
import type { AiToolResolver } from "./resolver";
import type { AuditPrincipal } from "./propose-apply/store";
import { buildLanguageModel } from "./chat/llm-provider";
import { executeTool } from "./tool-executor";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import { createActivationPrepareStep } from "./tools/activation.logic";
import { renderGuidanceSections, type GuidanceRegistry } from "./guidance";
import { composeAgentPrompt, toUntrustedModelOutput } from "./untrusted-data";

// The last step is reserved for the forced answer (tools removed via
// `prepareStep`), so an action gets `DEFAULT_MAX_STEPS - 1` rounds of tool use
// by default. Authors can override per-action up to the config schema's cap.
const DEFAULT_MAX_STEPS = 12;

/** Provider-safe name of the memory-save tool (dots map to underscores). */
const MEMORY_SAVE_TOOL_NAME = "ai_saveMemory";
/** Max `saveMemory` calls one unattended run may make (see the per-run cap). */
export const MAX_MEMORY_SAVES_PER_RUN = 3;

/**
 * Drop `alwaysInject` from an unattended `saveMemory` input. Exported for tests.
 * Non-object input is returned unchanged (the tool's own schema rejects it).
 */
export function stripAlwaysInject(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return input;
  }
  if (!("alwaysInject" in input)) return input;
  const { alwaysInject: _dropped, ...rest } = input as Record<string, unknown>;
  return rest;
}

/** Whether another `saveMemory` is allowed given how many a run has already done. */
export function memorySaveAllowed(savesSoFar: number): boolean {
  return savesSoFar < MAX_MEMORY_SAVES_PER_RUN;
}

/**
 * How many times the structured-output pass re-prompts the model after its
 * output fails the author's schema before giving up. The validated artifact
 * contract is non-negotiable (a malformed object must never reach a downstream
 * `choose`/`condition`), but a near-miss is usually recoverable - so we feed the
 * failure back and let the model self-correct rather than hard-failing the step.
 */
const MAX_OUTPUT_REPAIR_ATTEMPTS = 2;

/**
 * Thrown from a headless tool's `execute` to signal a recoverable FAILURE (a
 * denied call, or the per-run memory-save cap). The AI SDK renders a thrown
 * `execute` error as a distinct `tool-error` result part, so the unattended
 * model is told the call failed and self-corrects — instead of receiving
 * `{ error }` as a success value it can misread as the tool's data. A separate
 * class lets the wrapper re-throw a cap error unchanged without re-wrapping.
 */
export class AgentToolFailureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentToolFailureError";
  }
}

/** Injectable model functions (so the runner is unit-testable without a model). */
/** Tokens one agent run used, summed over every model request it made. */
export interface AgentRunUsage {
  inputTokens: number;
  outputTokens: number;
}

/** The platform limits an unattended run is metered by. */
export interface AgentRunnerMeter {
  /** Throws (`SpendCapExceededError`) when the principal is over the connection's cap. */
  enforceSpendCap: (args: {
    principal: AuditPrincipal;
    connectionId: string;
    connection: OpenAiCompatibleConnection;
  }) => Promise<void>;
  /** Writes the tokens a run used into the shared ledger. */
  recordSpend: (args: {
    principal: AuditPrincipal;
    connectionId: string;
    model: string | undefined;
    usage: AgentRunUsage;
  }) => Promise<void>;
  /** Throws (`ToolBudgetExceededError`) when the principal is over the tool budget. */
  enforceToolBudget: (args: { principal: AuditPrincipal }) => Promise<void>;
}

/**
 * Key the run's principal for the spend ledger and the tool budget. A service
 * principal has no ledger identity, so it is refused (as chat refuses it)
 * instead of running unmetered.
 */
export function meteringPrincipal({ principal }: { principal: AuthUser }): AuditPrincipal {
  if (principal.type === "user" || principal.type === "application") {
    return { kind: principal.type, id: principal.id };
  }
  throw new Error("AI agent runs need a user or application principal to meter their spend.");
}

export interface AgentRunnerModelFns {
  generateText: typeof generateText;
  generateObject: typeof generateObject;
}

/** The error the model reads, with every validation issue it has to fix. */
function describeToolFailure(error: unknown): string {
  const message = extractErrorMessage(error);
  if (!(error instanceof ToolValidationError)) return message;
  const issues = error.issues
    .filter((issue) => !message.includes(issue.message))
    .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`);
  return [message, ...issues].join("\n");
}

export function createAgentRunner({
  resolver,
  resolveConnection,
  guidance,
  recordToolCall,
  modelFns,
  meter,
}: {
  /** The platform's spend cap, spend ledger and tool budget. REQUIRED. */
  meter: AgentRunnerMeter;
  resolver: AiToolResolver;
  resolveConnection: (
    connectionId: string,
  ) => Promise<OpenAiCompatibleConnection | undefined>;
  /**
   * Domain guidance sections contributed by plugins; a section is folded into
   * the system prompt when the principal can use one of its tools.
   */
  guidance?: GuidanceRegistry;
  /**
   * Best-effort audit hook, called once per tool invocation. Lets the host
   * record the call into the durable AI audit log (with the `automation`
   * transport). Failures here never break the agent loop.
   */
  recordToolCall?: (args: {
    principal: AuthUser;
    toolName: string;
    effect: AiToolEffect;
    input: unknown;
    ok: boolean;
    error?: string;
  }) => Promise<void>;
  modelFns?: Partial<AgentRunnerModelFns>;
}): AiAgentRunner {
  const gen = modelFns?.generateText ?? generateText;
  const genObj = modelFns?.generateObject ?? generateObject;

  return async ({
    principal,
    rpcClient,
    connectionId,
    model,
    systemPrompt,
    prompt: rawPrompt,
    untrustedContext,
    outputSchema,
    maxSteps,
  }) => {
    // Separate the author's task from run data the author does not control,
    // so injected text in a trigger payload cannot pose as instructions.
    const prompt = composeAgentPrompt({ prompt: rawPrompt, untrustedContext });
    const connection = await resolveConnection(connectionId);
    if (!connection) {
      throw new Error(
        "The AI connection was not found or is not a valid OpenAI-compatible connection.",
      { cause: { connectionId } },
      );
    }
    const languageModel: LanguageModel = buildLanguageModel({
      connection,
      model,
    });

    // The platform's limits first: a principal over the connection's spend cap
    // or the tool budget gets no request at all.
    const billed = meteringPrincipal({ principal });
    await meter.enforceSpendCap({ principal: billed, connectionId, connection });
    await meter.enforceToolBudget({ principal: billed });

    // A budget breach inside a tool call ends the whole run, not just that
    // call: the model must not be left to talk on without the data it asked for.
    const stop = new AbortController();
    let breach: Error | undefined;
    const used: AgentRunUsage = { inputTokens: 0, outputTokens: 0 };
    const addUsage = (usage: LanguageModelUsage | undefined) => {
      used.inputTokens += usage?.inputTokens ?? 0;
      used.outputTokens += usage?.outputTokens ?? 0;
    };

    // Offer the principal's read + mutate tools (never destructive - no human
    // to confirm). Contract-projected and hand-authored tools run through the
    // SAME executor with `rpcClient` (bound to the principal), so handler-side
    // authz still holds.
    const allowedTools = await resolver.resolveToolsAsync(principal, {
      transport: "automation",
    });
    const offered = allowedTools.filter((t) => t.effect !== "destructive");

    const toolCalls: AgentTaskToolCall[] = [];
    // Per-run cap on memory writes: the unattended agent auto-applies mutates
    // with no human confirm, so bound how many memories one run can save (the
    // prompt also asks for at most one). Prevents a looping run from flooding
    // memory. Recall/search is unbounded.
    let memorySaves = 0;
    const sdkTools: Record<string, Tool> = {};
    for (const t of offered) {
      const invoke = async (input: unknown) => {
        const { modelOutput } = await executeTool({
          tool: t,
          // An unattended run may save memories but never mark one
          // always-applied: that would let one run's (possibly injected)
          // output steer every future conversation.
          input:
            t.id === MEMORY_SAVE_TOOL_NAME ? stripAlwaysInject(input) : input,
          principal,
          transport: "automation",
          rpcClient,
          resolver,
          // The AI SDK already validated the model's arguments.
          validateInput: false,
        });
        return modelOutput;
      };

      sdkTools[t.id] = aiTool({
        description: t.description,
        // Single model-boundary date handling, same as the chat tool path.
        inputSchema: toModelSchema(t.input as z.ZodType),
        // Tool results are data from the platform and external systems, never
        // instructions: wrap what the model sees as an untrusted-data block.
        toModelOutput: ({ output }) =>
          toUntrustedModelOutput({ toolName: t.id, output }),
        execute: async (input: unknown) => {
          // Enforce the per-run memory-save cap before invoking. The cap is a
          // FAILURE the model must self-correct around, so surface it as a
          // thrown tool error (a `tool-error` result part), NOT a success value
          // the model can mistake for "saved" - the same error-vs-value
          // distinction the chat path makes.
          if (t.id === MEMORY_SAVE_TOOL_NAME && !memorySaveAllowed(memorySaves)) {
            const message = `Memory save limit for this run reached (${MAX_MEMORY_SAVES_PER_RUN}); not saving again.`;
            toolCalls.push({ tool: t.id, ok: false });
            throw new AgentToolFailureError(message);
          }
          // The same call can be harmless with one input and need a person's
          // yes with another; nobody is here to give it.
          if (aiCallEffect({ tool: t, input }) === "destructive") {
            toolCalls.push({ tool: t.id, ok: false });
            throw new AgentToolFailureError(
              `"${t.id}" with these arguments needs a person's confirmation, and this run is unattended. Leave this step out and say so in your answer.`,
            );
          }
          await meter.enforceToolBudget({ principal: billed }).catch((error: unknown) => {
            breach = new Error(extractErrorMessage(error));
            stop.abort(breach);
            toolCalls.push({ tool: t.id, ok: false });
            throw breach;
          });
          try {
            const result = await invoke(input);
            if (t.id === MEMORY_SAVE_TOOL_NAME) memorySaves += 1;
            toolCalls.push({ tool: t.id, ok: true });
            if (recordToolCall) {
              await recordToolCall({
                principal,
                toolName: t.id,
                effect: t.effect,
                input,
                ok: true,
              }).catch(() => {});
            }
            return result;
          } catch (error) {
            // The tool FAILED (e.g. a missing-permission denial). Surface it as a
            // thrown tool error so the AI SDK renders a distinct `tool-error`
            // result part and the unattended model self-corrects, instead of
            // returning `{ error }` as a success value it reads as data. An error
            // we threw ourselves (the memory cap) is re-thrown unchanged.
            const message = describeToolFailure(error);
            toolCalls.push({ tool: t.id, ok: false });
            if (recordToolCall) {
              await recordToolCall({
                principal,
                toolName: t.id,
                effect: t.effect,
                input,
                ok: false,
                error: message,
              }).catch(() => {});
            }
            throw error instanceof AgentToolFailureError
              ? error
              : new AgentToolFailureError(message);
          }
        },
      });
    }

    // Only core tools are offered at first; the agent discovers the rest through
    // `ai.findTools` and they stay active for the rest of the run.
    const availableNames = new Set(offered.map((t) => t.id));
    const coreNames = offered.filter((t) => t.core).map((t) => t.id);
    const guidanceBlock = guidance
      ? renderGuidanceSections({
          sections: guidance.buildGuidanceSections({ principalTools: offered }),
        })
      : "";

    // Append the date/time context at call time (NOT module load) so the model
    // gets the CURRENT instant and the host-zone wire contract. Headless: no
    // operator, so the reference zone is the host/container TZ.
    const dateContext = buildDateTimeContext({ audience: "headless" });
    let reported = false;
    const effectiveMaxSteps = maxSteps ?? DEFAULT_MAX_STEPS;
    let text: string;
    let object: unknown;
    try {
    const generated = await gen({
      model: languageModel,
      // The non-negotiable headless baseline plus any author override (appended,
      // never substituted), so an override can add task framing but can never
      // drop a boundary/safety line - then the live date/time context.
      system: [
        buildHeadlessSystemPrompt({
          override: systemPrompt,
          availableNames,
        }),
        `## Current time\n${dateContext}`,
        guidanceBlock,
      ]
        .filter(Boolean)
        .join("\n\n"),
      prompt,
      tools: sdkTools,
      abortSignal: stop.signal,
      // Every finished step counts, so a run that is cut off (tool budget,
      // abort) still pays for the tokens it did use.
      onStepFinish: (step) => {
        reported = true;
        addUsage(step.usage);
      },
      stopWhen: stepCountIs(effectiveMaxSteps),
      // On the final step, remove all tools so the action always produces a
      // text summary instead of an empty one (model spent its last step on a
      // tool call). activeTools:[] avoids the toolChoice:"none" markup-leak path.
      prepareStep: createActivationPrepareStep({
        maxSteps: effectiveMaxSteps,
        coreNames,
        persistedNames: [],
        availableNames,
      }),
    });

    if (!reported) addUsage(generated.totalUsage ?? generated.usage);
    text = generated.text;
    if (outputSchema) {
      object = await generateStructuredWithRepair({
        genObj,
        languageModel,
        outputSchema,
        taskPrompt: prompt,
        analysis: text,
        addUsage,
      });
    }
    } catch (error) {
      throw breach ?? error;
    } finally {
      if (used.inputTokens + used.outputTokens > 0) {
        await meter
          .recordSpend({ principal: billed, connectionId, model: model ?? connection.defaultModel, usage: used })
          .catch(() => {});
      }
    }

    return { text, object, toolCalls };
  };
}

/**
 * Run the structured-output pass with a bounded self-correction loop: if the
 * model's output fails the schema, feed the validation error back and retry up
 * to {@link MAX_OUTPUT_REPAIR_ATTEMPTS} times before giving up. This closes the
 * feedback loop so a recoverable near-miss (e.g. an enum value just outside the
 * allowed set) self-corrects instead of failing the whole action - while the
 * schema contract still holds: after the retries are exhausted the last error
 * propagates and the step fails rather than emitting a malformed artifact.
 *
 * We retry on ANY thrown error (bounded), feeding its message back as guidance:
 * a schema mismatch is by far the dominant `generateObject` failure, and harm-
 * lessly re-attempting a transient fault a couple of times is acceptable. The
 * final failure is re-thrown for the caller (the AI action) to surface.
 */
async function generateStructuredWithRepair({
  genObj,
  languageModel,
  outputSchema,
  taskPrompt,
  analysis,
  addUsage,
}: {
  addUsage: (usage: LanguageModelUsage | undefined) => void;
  genObj: typeof generateObject;
  languageModel: LanguageModel;
  outputSchema: z.ZodType;
  taskPrompt: string;
  analysis: string;
}): Promise<unknown> {
  // Same single model-boundary date handling as the tool path: the schema's
  // dates must serialize AND the model's ISO strings coerce back to Date.
  const schema = toModelSchema(outputSchema);
  // Describe the required shape IN THE PROMPT. The OpenAI-compatible provider has
  // `supportsStructuredOutputs: false`, so the JSON schema sent via
  // `responseFormat` is dropped by the SDK (warns + ignored) — without this the
  // model is never told which fields are required and omits them. Embedding the
  // JSON Schema makes structured output work on any OpenAI-compatible model.
  const schemaJson = JSON.stringify(toJsonSchema(outputSchema));
  const baseSystem =
    "Produce the structured result from the analysis below. Use only information " +
    "present in it; do not invent values. Respond with ONLY a single JSON object " +
    "that conforms EXACTLY to this JSON Schema — include every required field and " +
    `add no extra fields:\n${schemaJson}`;
  let repairNote = "";
  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_OUTPUT_REPAIR_ATTEMPTS; attempt++) {
    try {
      const res = await genObj({
        model: languageModel,
        schema,
        system: `${baseSystem}${repairNote}`,
        prompt: `Task: ${taskPrompt}\n\n--- Analysis ---\n${analysis}`,
      });
      addUsage(res.usage);
      return res.object;
    } catch (error) {
      // A rejected attempt was still billed: its usage rides on the error.
      if (NoObjectGeneratedError.isInstance(error)) addUsage(error.usage);
      lastError = error;
      repairNote = buildRepairNote({ error, schemaJson, attempt });
    }
  }
  throw lastError;
}

/**
 * Build escalating repair guidance after a structured-output attempt failed.
 *
 * The generic `NoObjectGeneratedError` message ("response did not match schema")
 * is useless to the model — the actionable detail lives in its `cause` (the
 * field-level validation errors, e.g. "reason: expected string, received
 * undefined") and its `text` (what the model actually returned). We feed BOTH
 * back, restate the full schema with "every required field" emphasis, and get
 * firmer after a repeated miss. This is what "dumber" models that ignore the
 * schema on the first pass need to self-correct instead of failing the step.
 */
function buildRepairNote({
  error,
  schemaJson,
  attempt,
}: {
  error: unknown;
  schemaJson: string;
  attempt: number;
}): string {
  const e = error as { text?: unknown; cause?: unknown };
  const cause = e.cause as { message?: unknown } | undefined;
  const detail =
    typeof cause?.message === "string" && cause.message.trim()
      ? cause.message
      : extractErrorMessage(error);
  const returned =
    typeof e.text === "string" && e.text.trim()
      ? ` You returned: ${e.text.slice(0, 600)}.`
      : "";
  const firmer =
    attempt >= 1
      ? " This has now failed more than once — read the schema again and return EVERY required field, correctly typed, with NOTHING else."
      : "";
  return (
    ` Your previous output was REJECTED because it did not match the required schema.${returned}` +
    ` Validation errors: ${detail}.` +
    " Respond with ONLY a single JSON object matching this schema, every required" +
    ` field present and no extra fields or prose:\n${schemaJson}.${firmer}`
  );
}
