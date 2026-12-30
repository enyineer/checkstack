/**
 * The server at one address cannot be reached or does not answer, so the next
 * address of the same provider may be tried. An answer of any kind (a refusal
 * included) is never this error.
 */
export class SipUnreachableError extends Error {}

/** The address answered 503 Service Unavailable: another one may serve. */
export class SipUnavailableError extends Error {}

/** The registrar answered the sign-in with a refusal (503 aside). */
export class SipSignInRefusedError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
