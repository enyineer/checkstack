import { extractErrorMessage } from "@checkstack/common";
import type { CallConversationEngine } from "@checkstack/voice-backend-api";
import type { CompiledCallFlow } from "@checkstack/voice-common";

import { DEFAULT_COMPOSE_BUDGET_SECONDS } from "@checkstack/voice-common";
import { ASSISTANT_NONE_WORDS, noAnswerLog, noneReason } from "./no-answer";

/** Time the assistant gets to write a text when its step sets no budget. */
export const COMPOSE_BUDGET_MS = DEFAULT_COMPOSE_BUDGET_SECONDS * 1000;

/**
 * Plain speech only: markup, links and control characters out, whitespace
 * collapsed, cut to `maxWords`. Generated text is untrusted: it is spoken, not
 * interpreted. Returns undefined for nothing usable.
 */
export function sanitizeComposedText({
  text,
  maxWords,
}: {
  text: string;
  maxWords: number;
}): string | undefined {
  const cleaned = text
    .replaceAll(/https?:\/\/\S+/gi, " ")
    .replaceAll(/[`*_#>~|\\[\]{}<>]/g, " ")
    // eslint-disable-next-line no-control-regex
    .replaceAll(/[\u0000-\u001F\u007F]/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  if (cleaned === "") return undefined;
  const words = cleaned.split(" ");
  return words.length > maxWords ? words.slice(0, maxWords).join(" ") : cleaned;
}

/**
 * Ask the assistant to write every assistant-written `say` step of a flow.
 * All are asked at once, each within its own step's time budget
 * (`budgetSeconds`, default 4 s); a step that fails, times out or comes back
 * empty is simply absent from the result, and the interpreter speaks its
 * fallback. Never throws.
 */
export async function composeAssistantTexts({
  flow,
  engine,
  connectionId,
  variables,
  locale,
  calleeUserId,
  log,
}: {
  flow: CompiledCallFlow;
  engine: CallConversationEngine | undefined;
  /** The AI connection chosen for calls; none means no composing. */
  connectionId: string | undefined;
  variables: Record<string, string>;
  locale: string;
  calleeUserId: string;
  log?: (message: string) => void;
}): Promise<Record<string, string>> {
  if (!engine || connectionId === undefined) return {};
  const nodes = flow.nodes.flatMap((node) =>
    node.compose ? [{ id: node.id, compose: node.compose }] : [],
  );
  if (nodes.length === 0) return {};
  if (!(await engine.isAvailable({ connectionId }).catch(() => false)))
    return {};
  const entries = await Promise.all(
    nodes.map(async ({ id, compose }) => {
      const signal = AbortSignal.timeout(compose.budgetSeconds * 1000);
      try {
        const result = await Promise.race([
          engine.compose({
            connectionId,
            instruction: compose.instruction,
            variables,
            locale,
            maxWords: compose.maxWords,
            calleeUserId,
            signal,
          }),
          new Promise<never>((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => reject(new Error("compose budget exceeded")),
              {
                once: true,
              },
            );
          }),
        ]);
        const text = sanitizeComposedText({
          text: result.text,
          maxWords: compose.maxWords,
        });
        if (!text)
          log?.(
            `The assistant wrote nothing for step ${id} (${noAnswerLog({ reason: noneReason(result), diagnostics: result.diagnostics })})`,
          );
        return text ? ([id, text] as const) : undefined;
      } catch {
        return;
      }
    }),
  );
  return Object.fromEntries(entries.filter((entry) => entry !== undefined));
}

/** How often a text is spoken by the steps of a flow. */
function timesSpoken({ value, text }: { value: unknown; text: string }): number {
  if (value === text) return 1;
  if (typeof value !== "object" || value === null) return 0;
  let times = 0;
  for (const [key, child] of Object.entries(value)) {
    // What the assistant is told is never spoken.
    if (key !== "compose") times += timesSpoken({ value: child, text });
  }
  return times;
}

/**
 * For writing the assistant's texts WHILE the phone rings: the flow keeps its
 * fallback texts, and each is replaced when it is about to be spoken. Returns
 * undefined when a fallback text is also spoken by another step, which makes
 * replacing by text ambiguous: then the texts are written before dialing.
 */
export function composeRewrites({
  flow,
  composed,
}: {
  flow: CompiledCallFlow;
  composed: Promise<Record<string, string>>;
}): ReadonlyMap<string, Promise<string>> | undefined {
  const rewrites = new Map<string, Promise<string>>();
  for (const node of flow.nodes) {
    if (!node.compose || !("text" in node) || typeof node.text !== "string")
      continue;
    const fallback = node.text;
    if (timesSpoken({ value: flow.nodes, text: fallback }) > 1) return;
    rewrites.set(
      fallback,
      composed.then((texts) => texts[node.id] ?? fallback),
    );
  }
  return rewrites;
}

/** Time the builder's preview gives the assistant when the step sets no budget: longer than a live call's. */
export const PREVIEW_BUDGET_MS = 20_000;

export interface ComposePreview {
  /** What the call would say: the composed text, or the fallback. */
  text: string;
  /** True when the fallback text is what would be spoken. */
  usedFallback: boolean;
  /** Why the fallback was used (no assistant, too slow, an error). */
  reason?: string;
}

/**
 * Compose one assistant text the way a call does, for the builder's preview:
 * the same engine, limits and sanitizing, with a longer budget and an honest
 * answer about whether the fallback would have been spoken.
 */
export async function previewComposedText({
  engine,
  connectionId,
  instruction,
  fallback,
  maxWords,
  variables,
  locale,
  calleeUserId,
  budgetMs = PREVIEW_BUDGET_MS,
}: {
  engine: CallConversationEngine | undefined;
  connectionId: string | undefined;
  instruction: string;
  fallback: string;
  maxWords: number;
  variables: Record<string, string>;
  locale: string;
  calleeUserId: string;
  budgetMs?: number;
}): Promise<ComposePreview> {
  if (!engine || connectionId === undefined) {
    return {
      text: fallback,
      usedFallback: true,
      reason:
        "No AI connection is chosen for calls (Settings > Voice calls > Assistant), so calls speak the fallback text.",
    };
  }
  if (!(await engine.isAvailable({ connectionId }).catch(() => false))) {
    return {
      text: fallback,
      usedFallback: true,
      reason:
        "The AI connection chosen for calls is not available, so calls speak the fallback text.",
    };
  }
  const signal = AbortSignal.timeout(budgetMs);
  try {
    const result = await Promise.race([
      engine.compose({
        connectionId,
        instruction,
        variables,
        locale,
        maxWords,
        calleeUserId,
        signal,
      }),
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(new Error("The assistant took too long.")),
          {
            once: true,
          },
        );
      }),
    ]);
    const text = sanitizeComposedText({ text: result.text, maxWords });
    return text
      ? { text, usedFallback: false }
      : {
          text: fallback,
          usedFallback: true,
          reason: `The assistant wrote nothing usable: ${ASSISTANT_NONE_WORDS[noneReason(result)]}.`,
        };
  } catch (error) {
    return {
      text: fallback,
      usedFallback: true,
      reason: extractErrorMessage(error),
    };
  }
}
