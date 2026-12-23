import { ORPCError } from "@orpc/server";
import { extractErrorMessage } from "@checkstack/common";
import type { AuthUser } from "@checkstack/backend-api";
import type { RequestAuthenticator } from "@checkstack/backend-api/host";
import type { Logger } from "@checkstack/common";
import { z } from "zod";
import { isClientRejection, mapPgErrorToHttp } from "./pg-http-errors";

/**
 * Nobody can tell who is calling, because the lookup failed (the database is
 * slow or away). NOT the same as "not signed in": answering 401 sends a
 * signed-in person to the sign-in page and makes API clients drop a good
 * credential, and a public endpoint would answer as if to a guest.
 */
export class AuthenticationUnavailableError extends Error {
  constructor({ cause }: { cause: unknown }) {
    super("Your sign-in could not be checked right now. Try again in a moment.", { cause });
    this.name = "AuthenticationUnavailableError";
  }
}

/** Better Auth's `APIError` carries the HTTP status it stands for. */
const rejectionSchema = z.object({ statusCode: z.number().int().min(400).max(499) });

/** Whether `error` is about the credential the caller sent, not about us. */
const isCredentialFault = (error: unknown): boolean =>
  isClientRejection(error) ||
  mapPgErrorToHttp(error) !== undefined ||
  rejectionSchema.safeParse(error).success;

/**
 * The caller behind `request`, or undefined when there is none.
 *
 * @throws {AuthenticationUnavailableError} when it could not be found out.
 */
export async function authenticateRequest({
  request,
  authenticator,
  logger,
}: {
  request: Request;
  /** undefined: no plugin authenticates people (yet). */
  authenticator: RequestAuthenticator | undefined;
  logger: Pick<Logger, "error">;
}): Promise<AuthUser | undefined> {
  if (!authenticator) return undefined;
  try {
    return await authenticator.validate(request);
  } catch (error) {
    if (isCredentialFault(error)) return undefined;
    logger.error(`[auth] could not check who is calling: ${extractErrorMessage(error)}`);
    throw new AuthenticationUnavailableError({ cause: error });
  }
}

/** The 503 for {@link AuthenticationUnavailableError}; undefined for any other error. */
export function authenticationUnavailableResponse({
  error,
  pathname,
}: {
  error: unknown;
  pathname: string;
}): Response | undefined {
  if (!(error instanceof AuthenticationUnavailableError)) return undefined;
  const body = new ORPCError("SERVICE_UNAVAILABLE", { message: error.message }).toJSON();
  return Response.json(pathname.startsWith("/rest/") ? body : { json: body }, {
    status: 503,
    headers: { "Retry-After": "5" },
  });
}
