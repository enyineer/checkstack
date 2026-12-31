import { readSignInMessage, signInMessageCookie } from "@checkstack/auth-common";

const onHttps = () => globalThis.location.protocol === "https:";

/** The sentence a sign-in method left for this browser (see `redirectToAuthError`). */
export function peekSignInMessage(): string | undefined {
  return readSignInMessage({ cookies: document.cookie, secure: onHttps() });
}

/** Remove it once it is on the screen: it belongs to one attempt. */
export function forgetSignInMessage(): void {
  document.cookie = signInMessageCookie({ message: "", secure: onHttps() });
}
