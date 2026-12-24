/**
 * How a sign-in method tells the error page why it said no. The address carries
 * only {@link SIGN_IN_MESSAGE_CODE}; the sentence travels in a cookie, which
 * only this installation can set. A sentence in the address would let anybody
 * send a link that puts their own words on our page.
 */

/** `?error=` of a refusal whose sentence waits in the cookie. */
export const SIGN_IN_MESSAGE_CODE = "sign_in_refused";

/** `?error=` when a new person signs in and only administrators add people. */
export const REGISTRATION_CLOSED_CODE = "registration_closed";

/** Long enough for a slow page load, too short to turn up again later. */
const SIGN_IN_MESSAGE_TTL_SECONDS = 60;

/** A cookie holds about 4000 bytes; one character needs up to 12. */
const MAX_LENGTH = 300;

/**
 * The page reads the cookie, so it is not HttpOnly. On https the `__Host-`
 * prefix keeps other sites of the same domain from setting it.
 */
const cookieName = ({ secure }: { secure: boolean }): string =>
  secure ? "__Host-checkstack-sign-in-message" : "checkstack-sign-in-message";

/** The cookie for the browser; an empty message removes it. */
export function signInMessageCookie({
  message,
  secure,
}: {
  message: string;
  secure: boolean;
}): string {
  // By whole characters: half of a surrogate pair cannot be encoded.
  const text = [...message.toWellFormed()].slice(0, MAX_LENGTH).join("");
  return [
    `${cookieName({ secure })}=${encodeURIComponent(text)}`,
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${text === "" ? 0 : SIGN_IN_MESSAGE_TTL_SECONDS}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** The message in a `Cookie` header or `document.cookie`, if there is one. */
export function readSignInMessage({
  cookies,
  secure,
}: {
  cookies: string;
  secure: boolean;
}): string | undefined {
  const start = `${cookieName({ secure })}=`;
  const value = cookies
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(start))
    ?.slice(start.length);
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}
