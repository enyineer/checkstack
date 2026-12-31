/**
 * Whose side a failed Twilio call is on (see `CallFailure`).
 *
 * | What Twilio said                                        | cause    |
 * | ------------------------------------------------------- | -------- |
 * | Unreachable, timeout, HTTP 5xx                          | provider |
 * | Credentials rejected, account not active                | provider |
 * | Caller number (From) invalid                            | provider |
 * | The dialed number is invalid or cannot be reached       | callee   |
 * | Geo permission, trial limits, rate limit, anything else | unknown  |
 */
import type {
  CallFailure,
  PhoneCheckStage,
} from "@checkstack/voice-common";
import { extractErrorMessage } from "@checkstack/common";
import { TwilioApiError } from "./rest";

const SIGN_IN_CODES = new Set([20_003, 20_404]);
const ACCOUNT_CODES = new Set([10_001, 20_005]);
const CALLER_NUMBER_CODES = new Set([21_210, 21_212, 21_606]);
const CALLEE_CODES = new Set([13_224, 21_211, 21_214, 21_217]);
const CALLEE_SIP_STATUSES = new Set([404, 410, 480, 484, 486, 600, 603, 604]);

const clip = (message: string) => message.slice(0, 500);

const provider = ({
  stage,
  message,
}: {
  stage: PhoneCheckStage;
  message: string;
}): CallFailure => ({ cause: "provider", stage, message: clip(message) });

export const setupFailure = (detail: string): CallFailure =>
  provider({ stage: "setup", message: `The Twilio settings cannot be used: ${detail}` });

export const inactiveAccountFailure = ({
  status,
}: {
  status: string;
}): CallFailure =>
  provider({
    stage: "sign-in",
    message: `The Twilio account is not active (status: ${status}).`,
  });

/** A request to the Twilio REST API that did not work. */
export function requestFailure({ error }: { error: unknown }): CallFailure {
  const detail = extractErrorMessage(error);
  if (!(error instanceof TwilioApiError)) {
    return provider({
      stage: "reach",
      message: `Twilio cannot be reached: ${detail}`,
    });
  }
  const code = error.code ?? 0;
  if (CALLEE_CODES.has(code)) {
    return { cause: "callee", message: clip(`Twilio cannot call this number. ${detail}`) };
  }
  if (error.status === 401 || SIGN_IN_CODES.has(code)) {
    return provider({
      stage: "sign-in",
      message: `Twilio rejected the sign-in. ${detail}`,
    });
  }
  if (ACCOUNT_CODES.has(code)) {
    return provider({
      stage: "sign-in",
      message: `The Twilio account cannot be used. ${detail}`,
    });
  }
  if (CALLER_NUMBER_CODES.has(code)) {
    return provider({
      stage: "call",
      message: `Twilio refuses the caller number. ${detail}`,
    });
  }
  if (error.status >= 500) {
    return provider({ stage: "reach", message: `Twilio has a problem. ${detail}` });
  }
  return { cause: "unknown", message: clip(`Twilio refused the call. ${detail}`) };
}

/** A call Twilio reports as `failed` or `canceled` afterwards. */
export function statusFailure({
  status,
  sipResponseCode,
  errorMessage,
}: {
  status: string;
  sipResponseCode: string | undefined;
  errorMessage: string | undefined;
}): CallFailure {
  if (status === "canceled") {
    return { cause: "unknown", message: "The call was canceled" };
  }
  const sip = Number(sipResponseCode);
  const detail = errorMessage ? ` ${errorMessage}` : "";
  if (CALLEE_SIP_STATUSES.has(sip)) {
    return { cause: "callee", message: clip(`The number could not be reached.${detail}`) };
  }
  if (sip >= 500 && sip < 600) {
    return provider({
      stage: "call",
      message: `Twilio could not connect the call.${detail}`,
    });
  }
  return { cause: "unknown", message: clip(`The call failed.${detail}`) };
}
