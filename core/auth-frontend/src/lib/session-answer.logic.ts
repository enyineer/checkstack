import type { AuthSession } from "../api";

/** What the auth client knows after its latest session request. */
export interface SessionRequest {
  data: unknown;
  isPending: boolean;
  /** The failure of the latest request. The client reports it with its status. */
  error: unknown;
}

/**
 * What the session request told us.
 *
 * - `answered`: the server said who is signed in, or that nobody is (a `null`
 *   session or a 401). Only this can sign somebody out.
 * - `waiting`:  the request is still on its way.
 * - `failed`:   no answer, a server fault, or something that is no session (a
 *   proxy's HTML page). It says NOTHING about being signed in.
 */
export type SessionAnswer =
  | { kind: "answered"; session: AuthSession | undefined }
  | { kind: "waiting" }
  | { kind: "failed"; error: Error };

function statusOf({ error }: { error: unknown }): unknown {
  return typeof error === "object" && error !== null ? Reflect.get(error, "status") : undefined;
}

/** The auth client reports a plain object for an HTTP failure, not an Error. */
function toError({ error }: { error: unknown }): Error {
  // eslint-disable-next-line no-restricted-syntax -- Needs the Error object itself, not only its message
  if (error instanceof Error) return error;
  const text = typeof error === "object" && error !== null ? Reflect.get(error, "message") : undefined;
  return Object.assign(new Error(typeof text === "string" ? text : ""), {
    status: statusOf({ error }),
  });
}

function isSession(data: unknown): data is AuthSession {
  return typeof data === "object" && data !== null && "user" in data;
}

/** PURE: read the state of the auth client as an answer. */
export function readSessionAnswer({ data, isPending, error }: SessionRequest): SessionAnswer {
  // A session we already know stays valid until the server says otherwise.
  if (isSession(data)) return { kind: "answered", session: data };
  if (isPending) return { kind: "waiting" };
  if (error !== null && error !== undefined) {
    return statusOf({ error }) === 401
      ? { kind: "answered", session: undefined }
      : { kind: "failed", error: toError({ error }) };
  }
  if (data === null || data === undefined) return { kind: "answered", session: undefined };
  return { kind: "failed", error: new Error("The server sent something that is not a session.") };
}
