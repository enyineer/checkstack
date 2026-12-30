import { authenticationUnavailableResponse } from "./plugin-manager/request-authentication";
import { isSocketOriginAllowed } from "./public-host/cors";

/** Refused with a response, or admitted as a person or (`undefined`) a guest. */
export type SignalSocketAdmission =
  | { admitted: false; response: Response }
  | { admitted: true; userId: string | undefined };

/**
 * Decide on an upgrade to the signal WebSocket. The socket carries the private
 * signals of the session's user, so the origin is checked before the session
 * is read. A guest is admitted: broadcast signals are for everyone.
 */
export async function admitSignalSocket({
  request,
  resolveCorsOrigin,
  resolveUserId,
}: {
  request: Request;
  resolveCorsOrigin: (origin: string) => Promise<string | null>;
  resolveUserId: (request: Request) => Promise<string | undefined>;
}): Promise<SignalSocketAdmission> {
  const originAllowed = await isSocketOriginAllowed({
    header: (name) => request.headers.get(name),
    resolveCorsOrigin,
  });
  if (!originAllowed) {
    return { admitted: false, response: new Response("Forbidden origin", { status: 403 }) };
  }

  try {
    return { admitted: true, userId: await resolveUserId(request) };
  } catch (error) {
    // Refused, so the browser tries again. Connected as a guest it would
    // miss its private signals until the next page load.
    const { pathname } = new URL(request.url);
    const response = authenticationUnavailableResponse({ error, pathname });
    if (response) return { admitted: false, response };
    throw error;
  }
}
