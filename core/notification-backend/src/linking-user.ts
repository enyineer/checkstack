import { isDelegatedCaller, type AuthService } from "@checkstack/backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";

/**
 * Who links a channel or an identity in an OAuth callback. Linking changes where
 * a person is reached, so it needs their own session: an access token or a
 * connected app counts as nobody.
 */
export function createLinkingUserReader({
  auth,
}: {
  auth: Pick<AuthService, "authenticate">;
}): (req: Request) => Promise<string | undefined> {
  return async (req) => {
    const principal = await auth.authenticate(req);
    return principal && "id" in principal && !isDelegatedCaller(principal)
      ? principal.id
      : undefined;
  };
}

/** The signed-in user of a callback, or undefined when there is none or it cannot be read. */
export async function sessionUserOf({
  req,
  getRequestUserId,
  logger,
}: {
  req: Request;
  getRequestUserId: (req: Request) => Promise<string | undefined>;
  logger: Pick<Logger, "warn">;
}): Promise<string | undefined> {
  try {
    return await getRequestUserId(req);
  } catch (error) {
    logger.warn(`Could not read who is signed in on a callback: ${extractErrorMessage(error)}`);
    return undefined;
  }
}

/**
 * Why a callback may not finish a connect flow, or undefined when it may: only
 * the signed-in user who started the flow finishes it. `message` is for the
 * person in the browser, `reason` for the log.
 */
export function linkingRefusal({
  sessionUserId,
  startedBy,
}: {
  sessionUserId: string | undefined;
  startedBy: string;
}): { message: string; reason: string } | undefined {
  if (sessionUserId === startedBy) return undefined;
  return sessionUserId === undefined
    ? {
        message:
          "You were not signed in to Checkstack in this browser, so nothing was connected. Sign in and start again.",
        reason: "no signed-in user",
      }
    : {
        message: "This was started by a different user, so nothing was connected. Start it again.",
        reason: "the session user did not start the flow",
      };
}
