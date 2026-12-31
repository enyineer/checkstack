import type { CallOutcome, SpeechReply } from "./call-events";

/** What the driver (a provider) must do, in order. */
export type CallCommand =
  | { type: "say"; text: string }
  | {
      type: "gather";
      stepId: string;
      prompt: string;
      timeoutSeconds: number;
      maxDigits: 1;
    }
  | {
      type: "listen";
      stepId: string;
      prompt: string;
      timeoutSeconds: number;
      maxSeconds: number;
    }
  | { type: "pause"; seconds: number }
  | { type: "hangup" }
  | { type: "outcome"; outcome: CallOutcome };

/**
 * What the driver reports. `stepId` is the id of the node being answered (the
 * name predates the graph and stays so providers need no change).
 */
export type InterpreterEvent =
  /** The call was answered. `composed` carries pre-composed assistant texts by node id. */
  | { type: "start"; composed?: Record<string, string> }
  | { type: "digits"; stepId: string; digits: string }
  | {
      type: "speech";
      stepId: string;
      text: string;
      confidence: number;
      reply?: SpeechReply;
      /** The part phrases are matched against, when the turn has several. */
      matchText?: string;
      /** The caller spoke over `said` and heard only `heard` of it. */
      cutOff?: { said: string; heard: string };
    }
  | { type: "timeout"; stepId: string }
  /** The callee hung up. */
  | { type: "hangup" };

/**
 * Something said on the call, kept on the call record so the assistant can
 * understand a follow-up question ("where is that error coming from?").
 * `call` is what the flow said, `assistant` an answer the assistant gave,
 * `caller` what the person called said (speech to text).
 */
export interface CallHistoryEntry {
  speaker: "call" | "caller" | "assistant";
  text: string;
  /** The caller spoke over it: `text` is only what they heard. */
  interrupted?: boolean;
}

export interface InterpreterState {
  status: "idle" | "waiting" | "done";
  /** The node awaiting input. */
  stepId?: string;
  /** How often each waiting node has been asked. */
  visits: Record<string, number>;
  /** How many spoken answers each node has given (they do not use up its retries). */
  answers?: Record<string, number>;
  /** The short "anything else?" was said: later turns just listen. */
  followedUp?: boolean;
  /** Spoken turns in a row that ended without an answer. */
  unanswered?: number;
  /** What was said so far, oldest first and bounded. Absent until something was said. */
  history?: CallHistoryEntry[];
  /** Texts composed for nodes that asked for them, by node id. */
  composed: Record<string, string>;
  /** The decision a node recorded; reported when the call ends. */
  outcome?: CallOutcome;
}

export function initialInterpreterState(): InterpreterState {
  return { status: "idle", visits: {}, composed: {} };
}

export interface InterpreterResult {
  state: InterpreterState;
  commands: CallCommand[];
}
