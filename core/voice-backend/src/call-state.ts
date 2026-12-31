import { countLabel } from "@checkstack/common";
import {
  interpretCall,
  MAX_HISTORY_CALLER_CHARS,
  type FlowNodeRegistry,
} from "@checkstack/voice-backend-api";
import {
  DEFAULT_ASSISTANT_BUDGET_SECONDS,
  isCompiledListenNode,
  type CallEvent,
  type CallOutcome,
  type CallStatus,
  clipText,
  withoutModelTexts,
  type CompiledCallFlow,
  type InterpreterEvent,
  type InterpreterState,
} from "@checkstack/voice-common";
import { unansweredSummary } from "./no-answer";
import type { CallTimelineEntry } from "./schema";

/** The slice of a stored call the reducer reads and rewrites. */
export interface CallStateInput {
  status: CallStatus;
  outcome: CallOutcome | null;
  digits: string[];
  timeline: CallTimelineEntry[];
  interpreterState: InterpreterState;
  compiledFlow: CompiledCallFlow;
}

export interface CallStateUpdate {
  status: CallStatus;
  outcome: CallOutcome | null;
  digits: string[];
  timeline: CallTimelineEntry[];
  interpreterState: InterpreterState;
  /** The outcome became `acknowledge` with this event. */
  acknowledged: boolean;
  /** The call has ended. */
  finished: boolean;
}

const TERMINAL = new Set<CallStatus>([
  "completed",
  "no_answer",
  "busy",
  "failed",
]);

export function isTerminalStatus({ status }: { status: CallStatus }): boolean {
  return TERMINAL.has(status);
}

const MAX_DIGITS_KEPT = 50;
const MAX_TIMELINE_KEPT = 100;
/** Most characters of assistant details one call record keeps. */
export const MAX_CALL_DETAIL_CHARS = 120_000;

/** Over the budget, the oldest turns lose the model's texts, never the facts. */
function withinDetailBudget(
  timeline: CallTimelineEntry[],
): CallTimelineEntry[] {
  const size = (entry: CallTimelineEntry) =>
    entry.details ? JSON.stringify(entry.details).length : 0;
  let total = timeline.reduce((sum, entry) => sum + size(entry), 0);
  return timeline.map((entry) => {
    if (total <= MAX_CALL_DETAIL_CHARS || !entry.details) return entry;
    const trimmed = {
      ...entry,
      details: withoutModelTexts({ details: entry.details }),
    };
    total -= size(entry) - size(trimmed);
    return trimmed;
  });
}

function appendTimeline({
  timeline,
  entry,
}: {
  timeline: CallTimelineEntry[];
  entry: CallTimelineEntry;
}): CallTimelineEntry[] {
  return withinDetailBudget([...timeline, entry].slice(-MAX_TIMELINE_KEPT));
}

/** What an event says in words: a failure's message, else its note. */
export function eventDetail({
  event,
}: {
  event: CallEvent;
}): string | undefined {
  if (event.type === "failed") return event.failure.message;
  return "detail" in event ? event.detail : undefined;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

type SpeechCallEvent = Extract<CallEvent, { type: "speech" }>;

/** How often the caller went on or spoke over the call in this turn. */
function turnNotes({ event }: { event: SpeechCallEvent }): string {
  const { turn } = event;
  if (!turn) return "";
  const notes = [
    turn.continued
      ? `the caller went on ${countLabel({ count: turn.continued, singular: "time" })}`
      : "",
    turn.stoppedRequests
      ? `${countLabel({ count: turn.stoppedRequests, singular: "model request" })} stopped`
      : "",
    turn.cutOff ? "the caller spoke over the call" : "",
    turn.falseInterruptions
      ? countLabel({
          count: turn.falseInterruptions,
          singular: "false interruption",
        })
      : "",
    turn.bargeInOff
      ? "voice no longer interrupts this call (too much noise or echo on the line)"
      : "",
  ].filter(Boolean);
  return notes.length === 0 ? "" : `; ${notes.join(", ")}`;
}

function heardDetail({ event }: { event: SpeechCallEvent }): string {
  const heard = `heard "${event.text.slice(0, MAX_HISTORY_CALLER_CHARS)}"${turnNotes({ event })}`;
  const took = event.timing?.recognitionMs;
  if (took === undefined) return heard;
  // What the caller waited for: the pause that ended the answer, then the engine.
  const silence = event.timing?.silenceMs;
  return silence === undefined
    ? `${heard} (speech recognition took ${seconds(took)})`
    : `${heard} (understood ${seconds(silence + took)} after the last word, speech recognition took ${seconds(took)} of that)`;
}

/** What the assistant did with an answer, in words for the call's timeline. */
function assistantDetail({
  event,
  flow,
}: {
  event: SpeechCallEvent;
  flow: CompiledCallFlow;
}): string {
  const { reply, timing, stepId } = event;
  if (!reply) return "";
  const after =
    timing?.answerMs === undefined ? "" : ` after ${seconds(timing.answerMs)}`;
  const step = flow.nodes.find((node) => node.id === stepId);
  const listen = isCompiledListenNode(step) ? step : undefined;
  switch (reply.kind) {
    case "speak": {
      const how = reply.notUnderstood
        ? "did not understand the words and said"
        : "answered";
      return clipText({ text: `${how}${after}: "${reply.text}"`, max: 500 });
    }
    case "end": {
      return clipText({
        text: `ended the call${after}, as the caller asked${reply.text ? `: "${reply.text}"` : ""}`,
        max: 500,
      });
    }
    case "intent": {
      const label = listen?.speech.find(
        (intent) => intent.id === reply.intent,
      )?.label;
      return `chose "${label ?? "an answer the step does not offer"}"${after}`;
    }
    case "unanswered": {
      const why = unansweredSummary({
        reason: reply.reason,
        details: reply.details,
        seconds: listen?.assistantSeconds ?? DEFAULT_ASSISTANT_BUDGET_SECONDS,
      });
      return clipText({ text: `no answer${after}: ${why}`, max: 500 });
    }
  }
}

/**
 * Apply one provider event to a call. Pure: the platform derives the outcome
 * of EVERY call from the events a provider reports by running the same
 * interpreter the provider drives, so a Twilio webhook and an in-process SIP
 * call end the same way. Events after the call ended are ignored, so a late
 * or duplicated webhook changes nothing.
 */
export function applyCallEvent({
  call,
  event,
  nodes,
}: {
  call: CallStateInput;
  event: CallEvent;
  nodes: FlowNodeRegistry;
}): CallStateUpdate {
  const unchanged: CallStateUpdate = {
    status: call.status,
    outcome: call.outcome,
    digits: call.digits,
    timeline: call.timeline,
    interpreterState: call.interpreterState,
    acknowledged: false,
    finished: isTerminalStatus({ status: call.status }),
  };
  if (unchanged.finished) return unchanged;

  let status = call.status;
  let state = call.interpreterState;
  let digits = call.digits;
  const detail = eventDetail({ event });
  let timeline = appendTimeline({
    timeline: call.timeline,
    entry: {
      status: event.type,
      at: event.at,
      ...(detail ? { detail } : {}),
      ...(event.type === "digits" ? { detail: `key ${event.digits}` } : {}),
      ...(event.type === "timeout"
        ? { detail: "no answer to the prompt" }
        : {}),
      ...(event.type === "speech" ? { detail: heardDetail({ event }) } : {}),
    },
  });
  if (event.type === "speech" && event.reply) {
    timeline = appendTimeline({
      timeline,
      entry: {
        status: "assistant",
        at: event.at,
        detail: assistantDetail({ event, flow: call.compiledFlow }),
        ...(event.reply.details ? { details: event.reply.details } : {}),
      },
    });
  }

  const run = (interpreterEvent: InterpreterEvent) => {
    state = interpretCall({
      flow: call.compiledFlow,
      state,
      event: interpreterEvent,
      nodes,
    }).state;
  };

  switch (event.type) {
    case "ringing": {
      // Reported late, it must not take an answered call back.
      if (status !== "answered") status = "ringing";
      break;
    }
    case "answered": {
      status = "answered";
      run({ type: "start" });
      break;
    }
    case "timeout": {
      if (state.status === "idle") {
        status = "answered";
        run({ type: "start" });
      }
      run({ type: "timeout", stepId: event.stepId });
      break;
    }
    case "digits":
    case "speech": {
      if (state.status === "idle") {
        status = "answered";
        run({ type: "start" });
      }
      if (event.type === "digits") {
        digits = [...digits, event.digits].slice(-MAX_DIGITS_KEPT);
        run({ type: "digits", stepId: event.stepId, digits: event.digits });
      } else {
        run({
          type: "speech",
          stepId: event.stepId,
          text: event.text,
          confidence: event.confidence,
          reply: event.reply,
          matchText: event.matchText,
          cutOff: event.turn?.cutOff,
        });
      }
      break;
    }
    case "no_answer":
    case "busy":
    case "failed": {
      status = event.type;
      break;
    }
    case "completed": {
      status = "completed";
      // The callee hung up (or the call ended) before the flow finished.
      if (state.status !== "done") run({ type: "hangup" });
      break;
    }
  }

  if (
    state.confirming &&
    state.confirmations !== call.interpreterState.confirmations
  ) {
    timeline = appendTimeline({
      timeline,
      entry: {
        status: "assistant",
        at: event.at,
        detail: "asked whether to take the alert before taking it",
      },
    });
  }

  const outcome = state.outcome ?? call.outcome;
  const acknowledged =
    outcome === "acknowledge" && call.outcome !== "acknowledge";
  if (outcome && outcome !== call.outcome) {
    timeline = appendTimeline({
      timeline,
      entry: { status: "outcome", at: event.at, detail: outcome },
    });
  }
  return {
    status,
    outcome,
    digits,
    timeline,
    interpreterState: state,
    acknowledged,
    finished: isTerminalStatus({ status }),
  };
}

export { initialInterpreterState } from "@checkstack/voice-common";
