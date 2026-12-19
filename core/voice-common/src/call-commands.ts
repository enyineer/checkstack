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
    }
  | { type: "timeout"; stepId: string }
  /** The callee hung up. */
  | { type: "hangup" };

export interface InterpreterState {
  status: "idle" | "waiting" | "done";
  /** The node awaiting input. */
  stepId?: string;
  /** How often each waiting node has been asked. */
  visits: Record<string, number>;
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
