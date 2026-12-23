import type { CallStatus } from "@checkstack/voice-common";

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

/** What else a call's timeline records besides its status. */
const TIMELINE_LABELS: Record<string, string> = {
  ...CALL_STATUS_LABELS,
  digits: "Keys pressed",
  timeout: "No answer to the question",
  speech: "Heard",
  outcome: "Outcome",
  acknowledgement: "Acknowledgement",
};

export function callStatusLabel({ status }: { status: CallStatus }): string {
  return CALL_STATUS_LABELS[status];
}

/** The word for a timeline entry; one this version does not know stays as sent. */
export function callTimelineLabel({ status }: { status: string }): string {
  return TIMELINE_LABELS[status] ?? status;
}
