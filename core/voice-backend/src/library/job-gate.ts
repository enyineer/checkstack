/**
 * Voice call jobs run only on pods whose speech engines are ready: a fresh pod
 * that is still installing an engine keeps serving normal traffic but does not
 * place a call. The queue framework has no per-pod claim filter, so a pod that
 * is not ready DEFERS the job (re-enqueues it a few seconds later under a new
 * job id, which a ready pod can take) and returns. `runCall` claims the call's
 * row, so a call is never placed twice even if two attempts overlap.
 */

export const GATE_RETRY_SECONDS = 5;
/** After this many deferrals (about 90 s) the call is run anyway and fails with a clear reason. */
export const GATE_MAX_ATTEMPTS = 18;

export interface GateInput {
  /** The provider speaks and listens through the platform's own engines (SIP). */
  usesPlatformSpeech: boolean;
  /** This pod can synthesize speech right now. */
  ttsReady: boolean;
  /** The flow has a `listen` step. */
  flowListens: boolean;
  /** Some speech recognition is chosen cluster-wide (a model, or a remote engine). */
  sttWanted: boolean;
  /** This pod can transcribe right now. */
  sttReady: boolean;
  attempt: number;
}

export type GateDecision =
  { action: "run" } | { action: "defer"; reason: string; nextAttempt: number };

export function decideCallClaim({
  usesPlatformSpeech,
  ttsReady,
  flowListens,
  sttWanted,
  sttReady,
  attempt,
}: GateInput): GateDecision {
  if (!usesPlatformSpeech) return { action: "run" };
  const missing: string[] = [];
  if (!ttsReady) missing.push("text to speech");
  if (flowListens && sttWanted && !sttReady) missing.push("speech recognition");
  if (missing.length === 0) return { action: "run" };
  if (attempt >= GATE_MAX_ATTEMPTS) return { action: "run" };
  return {
    action: "defer",
    reason: `This server is still preparing ${missing.join(" and ")}.`,
    nextAttempt: attempt + 1,
  };
}

/** The job id of a deferred attempt: unique per attempt, derived from the call id. */
export function deferredJobId({
  callId,
  attempt,
}: {
  callId: string;
  attempt: number;
}): string {
  return `${callId}~${attempt}`;
}
