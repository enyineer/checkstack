import {
  CallOutcomeSchema,
  type CallOutcome,
  type CallRecord,
  type CallStatus,
} from "@checkstack/voice-common";

const CALL_STATUS_LABELS: Record<CallStatus, string> = {
  queued: "Queued",
  placing: "Placing the call",
  ringing: "Ringing",
  answered: "Answered",
  completed: "Completed",
  no_answer: "No answer",
  busy: "Busy",
  failed: "Failed",
};

const OUTCOME_TEXT: Record<CallOutcome, string> = {
  acknowledge: "The person called acknowledged the alert",
  escalate: "The person called asked for the next step of the escalation",
  decline: "The person called declined",
  timeout: "The person called did not answer the question",
  hangup: "The call ended without an answer to the alert",
};

export function callStatusLabel({ status }: { status: CallStatus }): string {
  return CALL_STATUS_LABELS[status];
}

/** How the call ended, as a sentence part a person says. */
export function callOutcomeText({ outcome }: { outcome: CallOutcome }): string {
  return OUTCOME_TEXT[outcome];
}

/**
 * One entry of a call's timeline in words. The stored entry keeps its short
 * codes ("key 1", "done: ..."); a code this version does not know stays as sent.
 */
export function callTimelineText({
  entry: { status, detail },
}: {
  entry: Pick<CallRecord["timeline"][number], "status" | "detail">;
}): string {
  switch (status) {
    case "digits": {
      return `Key pressed: ${(detail ?? "").replace(/^key /, "")}`;
    }
    case "timeout": {
      return "No answer to the question";
    }
    case "speech": {
      return detail ? `Heard ${detail.replace(/^heard /, "")}` : "Heard something";
    }
    case "assistant": {
      return detail ? `Assistant ${detail}` : "Assistant";
    }
    case "acknowledgement": {
      return `Acknowledgement: ${(detail ?? "").replace(/^[a-z-]+: /, "")}`;
    }
    case "outcome": {
      const outcome = CallOutcomeSchema.safeParse(detail);
      return outcome.success
        ? callOutcomeText({ outcome: outcome.data })
        : (detail ?? status);
    }
    default: {
      const known: Record<string, string> = CALL_STATUS_LABELS;
      const label = known[status] ?? status;
      return detail ? `${label} (${detail})` : label;
    }
  }
}
