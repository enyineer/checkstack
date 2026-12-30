import {
  interpretCall,
  type FlowNodeRegistry,
} from "@checkstack/voice-backend-api";
import {
  type CallEvent,
  type CallOutcome,
  type CallStatus,
  type CompiledCallFlow,
  type InterpreterEvent,
  type InterpreterState,
} from "@checkstack/voice-common";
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

function appendTimeline({
  timeline,
  entry,
}: {
  timeline: CallTimelineEntry[];
  entry: CallTimelineEntry;
}): CallTimelineEntry[] {
  return [...timeline, entry].slice(-MAX_TIMELINE_KEPT);
}

/** What an event says in words: a failure's message, else its note. */
export function eventDetail({ event }: { event: CallEvent }): string | undefined {
  if (event.type === "failed") return event.failure.message;
  return "detail" in event ? event.detail : undefined;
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
      ...(event.type === "speech"
        ? { detail: `heard "${event.text.slice(0, 120)}"` }
        : {}),
    },
  });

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
      status = "ringing";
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
