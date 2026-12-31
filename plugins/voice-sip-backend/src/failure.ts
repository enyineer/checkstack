/**
 * Whose side a failed SIP call is on (see `CallFailure`). Every place that
 * knows what happened says it with these, from the SIP status or the typed
 * error it holds, never from the wording of a message.
 *
 * | What happened                                      | cause    |
 * | -------------------------------------------------- | -------- |
 * | The address is refused, or the settings are broken | provider |
 * | Name lookup or connection fails, nothing answers   | provider |
 * | Registration or digest sign-in refused             | provider |
 * | 402, 5xx                                           | provider |
 * | 404, 408, 410, 480, 484 to 487, 600, 603, 604      | callee   |
 * | 403 (account or one blocked destination)           | unknown  |
 * | An OPTIONS check that was only ignored             | unknown  |
 * | Anything else                                      | unknown  |
 */
import type { CallFailure, PhoneCheckStage } from "@checkstack/voice-common";

const CALLEE_STATUSES = new Set([
  404, 408, 410, 480, 484, 485, 486, 487, 600, 603, 604,
]);

/** Said when a trunk neither registers nor answers OPTIONS: many ignore OPTIONS. */
export const UNANSWERED_CHECK_MESSAGE =
  "The provider didn't answer the check. Place a test call to be sure.";

const clip = (message: string) => message.slice(0, 500);

const provider = ({
  stage,
  message,
}: {
  stage: PhoneCheckStage;
  message: string;
}): CallFailure => ({ cause: "provider", stage, message: clip(message) });

/** The settings cannot be used at all. */
export const setupFailure = (message: string) =>
  provider({ stage: "setup", message });
/** The provider cannot be found, connected to, or does not answer. */
export const reachFailure = (message: string) =>
  provider({ stage: "reach", message });
export const signInFailure = (message: string) =>
  provider({ stage: "sign-in", message });
export const callsRefusedFailure = (message: string) =>
  provider({ stage: "call", message });

/** A failure that says nothing about whose side it is on. */
export const unexplained = (message: string): CallFailure => ({
  cause: "unknown",
  message: clip(message || "The call did not work"),
});

/** The server could not open a port for the call audio. */
export const mediaFailure = (detail: string) =>
  callsRefusedFailure(`The call audio could not be set up: ${detail}`);

/** A final answer to an INVITE, after any sign-in. */
export function inviteStatusFailure({
  status,
  reason,
}: {
  status: number;
  reason: string;
}): CallFailure {
  const code = `${status} ${reason}`.trim();
  if (status === 401 || status === 407) {
    return signInFailure(`The phone provider rejected the sign-in (${code}).`);
  }
  if (status === 402 || (status >= 500 && status < 600)) {
    return callsRefusedFailure(
      `The phone provider refused the call (${code}).`,
    );
  }
  if (CALLEE_STATUSES.has(status)) {
    return {
      cause: "callee",
      message: clip(`The number could not be reached (${code}).`),
    };
  }
  return unexplained(
    status === 403
      ? `The phone provider refused the call (${code}).`
      : `The call did not work (${code}).`,
  );
}

/** A registrar that refused the sign-in. It has no destination, so never unknown. */
export function registerStatusFailure({
  status,
  message,
}: {
  status: number;
  message: string;
}): CallFailure {
  if ([401, 403, 404, 407].includes(status)) return signInFailure(message);
  // 423: the configured renewal time is not accepted.
  if (status === 423) return setupFailure(message);
  return reachFailure(message);
}
