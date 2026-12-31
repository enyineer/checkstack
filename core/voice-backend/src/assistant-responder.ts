import {
  callReplyWordLimit,
  type CallConversationEngine,
  type CallResponder,
} from "@checkstack/voice-backend-api";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import { redactCredentials } from "@checkstack/voice-backend-api";
import {
  isCompiledListenNode,
  offeredIntents,
  type AssistantDetails,
  type CallHistoryEntry,
  type CompiledCallFlow,
  type SpeechReply,
  type UnansweredReason,
} from "@checkstack/voice-common";
import type { CallFacts } from "@checkstack/common";
import { sanitizeComposedText } from "./compose";
import { sanitizeDetails } from "./assistant-details";
import { asksToEnd, isPlainGoodbye, withoutFarewell } from "./farewell";
import { noAnswerLog, noneReason } from "./no-answer";

/** The words a spoken answer aims for: it is read over a phone line. */
export const RESPOND_MAX_WORDS = 45;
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

const took = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** What was going on when the step's time ran out. */
function atTimeLimit({
  details,
  seconds,
}: {
  details: AssistantDetails;
  seconds: number;
}): AssistantDetails {
  const tool = details.tools.find((call) => call.ok === undefined);
  const request = details.requests.findIndex((made) => made.running);
  const running = tool
    ? ` The tool "${tool.name}" was still running after ${took(tool.ms)}.`
    : request === -1
      ? ""
      : ` Model request ${request + 1} was still running after ${took(details.requests[request]!.ms)}.`;
  return {
    ...details,
    problem: {
      kind: "time-limit",
      message: `It took longer than the ${countLabel({ count: seconds, singular: "second" })} this step allows.${running}`,
    },
  };
}

const noDetails = (totalMs: number): AssistantDetails => ({
  totalMs,
  requests: [],
  tools: [],
  dropped: [],
});

/**
 * The platform side of `listen` nodes in assistant mode: hands a transcript to
 * the call assistant under hard limits and returns only what a `speech` event
 * may carry. Whatever the assistant answers is filtered here, so a manipulated
 * model cannot do more than the node's own intents:
 *
 * - only an intent the node OFFERS is passed on (anything else is dropped);
 * - a spoken answer is sanitized to plain speech and cut to a word limit;
 * - a plain goodbye ends the call without asking the assistant, and a spoken
 *   goodbye never leaves it open: it ends the call when the person asked for
 *   that, and is left out when they did not;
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
  callId,
  facts,
  timeZone,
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
  /** The call this is, when it is one. */
  callId?: string;
  /** The ids of the call's system and problem, for lookups. */
  facts?: CallFacts;
  /** The zone of the person on the call, when it is known. */
  timeZone?: () => Promise<string | undefined>;
  log?: (message: string) => void;
}): CallResponder {
  return {
    async respond({
      stepId,
      transcript,
      signal: stopped,
    }): Promise<SpeechReply | undefined> {
      const step = flow.nodes.find((candidate) => candidate.id === stepId);
      if (!isCompiledListenNode(step) || step.mode !== "assistant")
        return undefined;
      const assistant = engine();
      if (!assistant) return undefined;
      const heard = transcript.trim().slice(0, MAX_TRANSCRIPT_CHARS);
      if (heard === "") return undefined;
      if (isPlainGoodbye({ text: heard, rules: step.speech }))
        return { kind: "end" };
      const allowed = offeredIntents({ node: step }).map((intent) => intent.id);
      const limit = AbortSignal.timeout(step.assistantSeconds * 1000);
      // Also ended when the caller goes on and the reply is not wanted anymore.
      const signal = stopped ? AbortSignal.any([limit, stopped]) : limit;
      const started = Date.now();
      let read: (() => AssistantDetails) | undefined;
      /** Taken the moment the time ran out: afterwards everything has "failed". */
      let atAbort: AssistantDetails | undefined;
      /** What the engine did, safe to store; `problem` fills in one it did not report. */
      const details = (
        problem?: AssistantDetails["problem"],
      ): AssistantDetails | undefined => {
        const reported =
          atAbort ?? read?.() ?? noDetails(Math.max(0, Date.now() - started));
        const found =
          limit.aborted
            ? atTimeLimit({
                details: reported,
                seconds: step.assistantSeconds,
              })
            : { ...reported, problem: reported.problem ?? problem };
        return sanitizeDetails(found);
      };
      const unanswered = ({
        reason,
        found,
      }: {
        reason: UnansweredReason;
        found: AssistantDetails | undefined;
      }): SpeechReply => ({
        kind: "unanswered",
        reason,
        ...(found ? { details: found } : {}),
      });
      try {
        const chosen = await connectionId();
        if (chosen === undefined) return undefined;
        const zone = await timeZone?.();
        const calls = assistant.respond({
          ...(callId ? { callId } : {}),
          ...(facts ? { facts } : {}),
          ...(zone ? { timeZone: zone } : {}),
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
          observe: (reader) => {
            read = reader;
          },
        });
        const reply = await Promise.race([
          calls,
          new Promise<never>((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => {
                atAbort = read?.();
                reject(new Error("assistant budget exceeded"));
              },
              {
                once: true,
              },
            );
          }),
        ]);
        const found = details();
        const extra = found ? { details: found } : {};
        const nothing = (reason: UnansweredReason): SpeechReply => {
          log?.(
            `The call assistant had no answer (${noAnswerLog({ reason, diagnostics: reply.kind === "none" ? reply.diagnostics : undefined, details: found })})`,
          );
          return unanswered({ reason, found });
        };
        if (reply.kind === "action") {
          return allowed.includes(reply.action)
            ? { kind: "intent", intent: reply.action, ...extra }
            : nothing("action-not-offered");
        }
        const speakableText = (text: string) =>
          sanitizeComposedText({
            text,
            maxWords: callReplyWordLimit({ maxWords: RESPOND_MAX_WORDS }),
          });
        if (reply.kind === "end") {
          const text = speakableText(reply.text ?? "");
          return { kind: "end", ...(text ? { text } : {}), ...extra };
        }
        if (reply.kind === "speak") {
          const text = speakableText(reply.text);
          if (!text) return nothing("empty");
          const { farewell, rest } = withoutFarewell({ text });
          if (farewell && asksToEnd({ text: heard }))
            return { kind: "end", text, ...extra };
          return {
            kind: "speak",
            // Never a goodbye on a call that goes on.
            text: farewell
              ? rest || (flow.messages.followUp ?? text)
              : text,
            ...(reply.notUnderstood ? { notUnderstood: true } : {}),
            ...extra,
          };
        }
        return nothing(
          noneReason({
            reason: reply.kind === "none" ? reply.reason : undefined,
          }),
        );
      } catch (error) {
        if (stopped?.aborted) return undefined;
        const reason = limit.aborted ? "budget" : "connection";
        const found = details({
          kind: "setup",
          message: redactCredentials({ text: extractErrorMessage(error) }),
        });
        log?.(
          `The call assistant failed (${noAnswerLog({ reason, details: found })})`,
        );
        return unanswered({ reason, found });
      }
    },
  };
}
