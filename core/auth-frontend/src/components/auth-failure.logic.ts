import {
  userFacingError,
  userFacingErrorText,
} from "@checkstack/common";

/**
 * What the pages before the app say when a request was refused. None of these
 * sentences tells whether an account exists for an email address.
 */

export const SIGN_IN_REFUSED = "Email or password is not right.";
export const SIGN_IN_FAILED =
  "Something went wrong while signing you in. Try again.";
export const SIGN_UP_REFUSED =
  "Could not create an account with these details. If you already have one, sign in or reset your password.";

/** better-auth puts its code on `code`; our own sign-in call on `name`. */
function codeOf({ error }: { error: unknown }): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code: unknown = Reflect.get(error, "code") ?? Reflect.get(error, "name");
  return typeof code === "string" ? code : undefined;
}

/** Why an email and password sign-in failed. */
export function signInFailureText({ error }: { error: unknown }): string {
  // A refused sign-in is a 401. A server that is away or somebody who tried too
  // often gets its own sentence.
  if (userFacingError({ error }).kind === "signedOut") return SIGN_IN_REFUSED;
  return userFacingErrorText({ error, fallback: SIGN_IN_FAILED });
}

/** Why a sign-up failed. */
export function signUpFailureText({ error }: { error: unknown }): string {
  if (codeOf({ error })?.startsWith("USER_ALREADY_EXISTS")) return SIGN_UP_REFUSED;
  return userFacingErrorText({ error, fallback: "Could not create the account. Try again." });
}

/** Whether the reset link itself is used up, so typing again cannot help. */
export function isDeadResetLink({ error }: { error: unknown }): boolean {
  return codeOf({ error }) === "INVALID_TOKEN";
}

/** Why a change of the password failed. */
export function changePasswordFailureText({ error }: { error: unknown }): string {
  if (codeOf({ error }) === "CREDENTIAL_ACCOUNT_NOT_FOUND") {
    return "Your account has no password here. Change it where you sign in.";
  }
  return userFacingErrorText({ error, fallback: "Could not change the password. Try again." });
}

/** Whether the current password was the wrong one. */
export function isWrongCurrentPassword({ error }: { error: unknown }): boolean {
  return codeOf({ error }) === "INVALID_PASSWORD";
}

/**
 * Why "send me a reset link" got nowhere, when that says nothing about the
 * account: nobody was reached, or this browser asked too often. Everything
 * else is `undefined`, and the page answers the same for every address.
 */
export function resetRequestFailureText({
  error,
}: {
  error: unknown;
}): string | undefined {
  const status: unknown =
    typeof error === "object" && error !== null ? Reflect.get(error, "status") : undefined;
  // 502 to 504 come from a proxy in front of Checkstack. A plain 500 stays
  // unmentioned: it could come from work that is only done for a real account.
  const saysNothingAboutTheAccount =
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    userFacingError({ error }).kind === "offline";
  return saysNothingAboutTheAccount
    ? userFacingErrorText({ error })
    : undefined;
}
