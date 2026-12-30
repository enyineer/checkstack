/**
 * Whose side a failed SIP call is on (see `CallFailure`). Reads the outcome's
 * SIP status and text:
 *
 * | What happened                                   | cause    |
 * | ----------------------------------------------- | -------- |
 * | Trunk cannot be resolved or reached, no answer  | provider |
 * | Registration or digest sign-in refused (401, 407) | provider |
 * | 402, 5xx                                        | provider |
 * | 404, 410, 480, 484 to 487, 408, 600, 603, 604   | callee   |
 * | 403 (account or one blocked destination)        | unknown  |
 * | Anything else                                   | unknown  |
 */
import {
  type CallFailure,
  type PhoneCheckStage,
} from "@checkstack/voice-common";

const CALLEE_STATUSES = new Set([
  404, 408, 410, 480, 484, 485, 486, 487, 600, 603, 604,
]);

const SIGN_IN_TEXT =
  /sign[ -]?in|password|credentials|authentication|does not know this account/i;
const UNANSWERED_TEXT =
  /no response|cannot send|did not answer (the call|options)/i;

/** The SIP status in "503 Service Unavailable" or "... (503 Service Unavailable). ...". */
function statusOf(detail: string): number | undefined {
  const match = /^([1-6]\d\d)\b|\(([1-6]\d\d)[ )]/.exec(detail);
  const status = match?.[1] ?? match?.[2];
  return status === undefined ? undefined : Number(status);
}

/** A sentence for people: a bare "503 Service Unavailable" gets words around it. */
function say({ detail, sentence }: { detail: string; sentence: string }) {
  const text = /^[1-6]\d\d\b/.test(detail) ? `${sentence} (${detail}).` : detail;
  return (text || sentence).slice(0, 500);
}

const provider = ({
  stage,
  message,
}: {
  stage: PhoneCheckStage;
  message: string;
}): CallFailure => ({ cause: "provider", stage, message });

/** The settings cannot be used at all. */
export const setupFailure = (detail: string): CallFailure =>
  provider({
    stage: "setup",
    message: say({ detail, sentence: "The SIP settings cannot be used" }),
  });

/** Failed before a call was started: finding the trunk, connecting, registering. */
export function connectFailure(detail: string): CallFailure {
  // A registrar's 403 is about the account: there is no destination yet.
  const signIn = SIGN_IN_TEXT.test(detail) || /\b40[137]\b/.test(detail);
  return provider(
    signIn
      ? {
          stage: "sign-in",
          message: `The phone provider rejected the sign-in: ${detail}`.slice(0, 500),
        }
      : {
          stage: "reach",
          message: `The phone provider cannot be reached: ${detail}`.slice(0, 500),
        },
  );
}

/** A started call that was refused or got no answer from the trunk. */
export function inviteFailure(detail: string): CallFailure {
  const status = statusOf(detail);
  if (status === 401 || status === 407) {
    return provider({
      stage: "sign-in",
      message: say({
        detail,
        sentence: "The phone provider rejected the sign-in",
      }),
    });
  }
  if (status === 403) {
    return {
      cause: "unknown",
      message: say({ detail, sentence: "The phone provider refused the call" }),
    };
  }
  if (status !== undefined && (status === 402 || (status >= 500 && status < 600))) {
    return provider({
      stage: "call",
      message: say({ detail, sentence: "The phone provider refused the call" }),
    });
  }
  if (status !== undefined && CALLEE_STATUSES.has(status)) {
    return {
      cause: "callee",
      message: say({ detail, sentence: "The number could not be reached" }),
    };
  }
  if (UNANSWERED_TEXT.test(detail)) {
    return provider({
      stage: "reach",
      message: say({ detail, sentence: "The phone provider did not answer" }),
    });
  }
  if (SIGN_IN_TEXT.test(detail)) {
    return provider({
      stage: "sign-in",
      message: say({
        detail,
        sentence: "The phone provider rejected the sign-in",
      }),
    });
  }
  return {
    cause: "unknown",
    message: say({ detail, sentence: "The call did not work" }),
  };
}

/** The server could not open a port for the call audio. */
export const mediaFailure = (detail: string): CallFailure =>
  provider({
    stage: "call",
    message: `The call audio could not be set up: ${detail}`.slice(0, 500),
  });

/** A failure that says nothing about whose side it is on. */
export const unexplained = (detail: string): CallFailure => ({
  cause: "unknown",
  message: say({ detail, sentence: "The call did not work" }),
});
