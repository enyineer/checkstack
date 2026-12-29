/**
 * The connection to the core went away before it answered. Says nothing about
 * any target: whoever waited for the answer skips its work instead of
 * reporting a failure.
 */
export class ConnectionLostError extends Error {
  constructor(what: string) {
    super(`Lost the connection to the core: ${what}`);
    this.name = "ConnectionLostError";
  }
}
