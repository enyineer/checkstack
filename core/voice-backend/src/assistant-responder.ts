import type {
  CallConversationEngine,
  CallResponder,
} from "@checkstack/voice-backend-api";
import {
  isCompiledListenNode,
  offeredIntents,
  type CompiledCallFlow,
  type SpeechReply,
} from "@checkstack/voice-common";
import { DEFAULT_ASSISTANT_BUDGET_SECONDS } from "@checkstack/voice-common";
import { sanitizeComposedText } from "./compose";

/** Time the assistant gets to decide about one answer when the step sets no budget (`assistantSeconds`). */
export const RESPOND_BUDGET_MS = DEFAULT_ASSISTANT_BUDGET_SECONDS * 1000;
/** A spoken answer is short: it is read over a phone line. */
export const RESPOND_MAX_WORDS = 30;
/** Longest transcript handed to the assistant (it is untrusted input). */
export const MAX_TRANSCRIPT_CHARS = 500;

/**
 * The platform side of `listen` nodes in assistant mode: hands a transcript to
 * the call assistant under hard limits and returns only what a `speech` event
 * may carry. Whatever the assistant answers is filtered here, so a manipulated
 * model cannot do more than the node's own intents:
 *
 * - only an intent the node OFFERS is passed on (anything else is dropped);
 * - a spoken answer is sanitized to plain speech and cut to a word limit;
 * - it must answer within the node's budget (`assistantSeconds`), else the
 *   node simply asks again;
 * - it never throws.
 */
export function createCallResponder({
  engine,
  connectionId,
  flow,
  variables,
  locale,
  calleeUserId,
}: {
  engine: () => CallConversationEngine | undefined;
  /** The AI connection chosen for calls, read when an answer arrives (the setting may change mid-call). */
  connectionId: () => Promise<string | undefined>;
  flow: CompiledCallFlow;
  variables: Record<string, string>;
  locale: string;
  calleeUserId: string;
}): CallResponder {
  return {
    async respond({ stepId, transcript }): Promise<SpeechReply | undefined> {
      const step = flow.nodes.find((candidate) => candidate.id === stepId);
      if (!isCompiledListenNode(step) || step.mode !== "assistant")
        return undefined;
      const assistant = engine();
      if (!assistant) return undefined;
      const heard = transcript.trim().slice(0, MAX_TRANSCRIPT_CHARS);
      if (heard === "") return undefined;
      const allowed = offeredIntents({ node: step }).map((intent) => intent.id);
      const signal = AbortSignal.timeout(step.assistantSeconds * 1000);
      try {
        const chosen = await connectionId();
        if (chosen === undefined) return undefined;
        if (!(await assistant.isAvailable({ connectionId: chosen })))
          return undefined;
        const reply = await Promise.race([
          assistant.respond({
            connectionId: chosen,
            transcript: heard,
            variables,
            locale,
            allowedActions: allowed,
            prompt: step.prompt,
            maxWords: RESPOND_MAX_WORDS,
            calleeUserId,
            signal,
          }),
          new Promise<never>((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => reject(new Error("assistant budget exceeded")),
              {
                once: true,
              },
            );
          }),
        ]);
        if (reply.kind === "action") {
          return allowed.includes(reply.action)
            ? { kind: "intent", intent: reply.action }
            : undefined;
        }
        if (reply.kind === "speak") {
          const text = sanitizeComposedText({
            text: reply.text,
            maxWords: RESPOND_MAX_WORDS,
          });
          return text ? { kind: "speak", text } : undefined;
        }
        return undefined;
      } catch {
        return undefined;
      }
    },
  };
}
