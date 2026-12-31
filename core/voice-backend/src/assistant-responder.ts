import type {
  CallConversationEngine,
  CallResponder,
} from "@checkstack/voice-backend-api";
import { extractErrorMessage } from "@checkstack/common";
import {
  isCompiledListenNode,
  offeredIntents,
  type CallHistoryEntry,
  type CompiledCallFlow,
  type SpeechReply,
  type UnansweredReason,
} from "@checkstack/voice-common";
import { sanitizeComposedText } from "./compose";
import { noAnswerLog, noneReason } from "./no-answer";

/** A spoken answer is short: it is read over a phone line. */
export const RESPOND_MAX_WORDS = 30;
/** Longest transcript handed to the assistant (it is untrusted input). */
export const MAX_TRANSCRIPT_CHARS = 500;
/** Most text of the call so far handed to the assistant. */
export const MAX_HISTORY_CHARS = 2500;

/** The history within its size: the first entry (what the call is about) and the newest that fit. */
export function boundedHistory({
  history,
}: {
  history: readonly CallHistoryEntry[];
}): CallHistoryEntry[] {
  const [opening, ...rest] = history;
  if (!opening) return [];
  let room = MAX_HISTORY_CHARS - opening.text.length;
  const newest: CallHistoryEntry[] = [];
  for (const entry of rest.toReversed()) {
    room -= entry.text.length;
    if (room < 0) break;
    newest.push(entry);
  }
  return [opening, ...newest.toReversed()];
}

function unanswered(reason: UnansweredReason): SpeechReply {
  return { kind: "unanswered", reason };
}

/**
 * The platform side of `listen` nodes in assistant mode: hands a transcript to
 * the call assistant under hard limits and returns only what a `speech` event
 * may carry. Whatever the assistant answers is filtered here, so a manipulated
 * model cannot do more than the node's own intents:
 *
 * - only an intent the node OFFERS is passed on (anything else is dropped);
 * - a spoken answer is sanitized to plain speech and cut to a word limit;
 * - it must answer within the node's budget (`assistantSeconds`);
 * - an assistant that was asked and has nothing is `unanswered` with the
 *   reason, so the call says so and the call's timeline shows why;
 * - it never throws.
 */
export function createCallResponder({
  engine,
  connectionId,
  flow,
  variables,
  locale,
  calleeUserId,
  history,
  log,
}: {
  engine: () => CallConversationEngine | undefined;
  /** The AI connection chosen for calls, read when an answer arrives (the setting may change mid-call). */
  connectionId: () => Promise<string | undefined>;
  flow: CompiledCallFlow;
  variables: Record<string, string>;
  locale: string;
  calleeUserId: string;
  /** What was said so far, read from the call record when an answer arrives (any pod). */
  history: () => Promise<readonly CallHistoryEntry[]>;
  log?: (message: string) => void;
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
          return unanswered("connection");
        const reply = await Promise.race([
          assistant.respond({
            connectionId: chosen,
            transcript: heard,
            history: boundedHistory({ history: await history() }),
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
        const nothing = (reason: UnansweredReason): SpeechReply => {
          log?.(
            `The call assistant had no answer (${noAnswerLog({ reason, diagnostics: reply.kind === "none" ? reply.diagnostics : undefined })})`,
          );
          return unanswered(reason);
        };
        if (reply.kind === "action") {
          return allowed.includes(reply.action)
            ? { kind: "intent", intent: reply.action }
            : nothing("action-not-offered");
        }
        if (reply.kind === "speak") {
          const text = sanitizeComposedText({
            text: reply.text,
            maxWords: RESPOND_MAX_WORDS,
          });
          return text ? { kind: "speak", text } : nothing("empty");
        }
        return nothing(
          noneReason({
            reason: reply.kind === "none" ? reply.reason : undefined,
          }),
        );
      } catch (error) {
        if (signal.aborted) return unanswered("budget");
        // The reason may name a server or carry a key: it goes to the log only.
        log?.(`The call assistant failed: ${extractErrorMessage(error)}`);
        return unanswered("connection");
      }
    },
  };
}
