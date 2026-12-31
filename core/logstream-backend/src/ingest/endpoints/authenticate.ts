/**
 * Shared request authentication for the ingest HTTP handlers: extract the
 * `ckls_` token from the `Authorization: Bearer` or `X-Checkstack-Token` header
 * and verify it. Returns the resolved stream + token, or a ready 401 Response.
 *
 * The token is verified FIRST. The per-IP limiter (see {@link PreAuthRateLimiter})
 * only decides how a request without a valid token is refused, so senders that
 * share an address with a misconfigured one keep sending. It is a per-pod,
 * in-memory singleton by default; tests inject their own instance.
 */

import {
  clientIpForLimits,
  trustedProxyHopsFromEnv,
} from "@checkstack/auth-backend-api";
import { extractIngestToken } from "@checkstack/logstream-common";
import type { IngestAuthenticator } from "../auth";
import { PreAuthRateLimiter } from "../rate-limit";
import { rateLimited, refuseUnauthenticated, TooManyLookupsError } from "@checkstack/ingest-utils";

export type AuthenticatedSource = { streamId: string; tokenId: string };

/**
 * Process-wide pre-auth limiter shared by every ingest handler on this pod. A
 * single instance so failure budgets are counted per IP across all endpoints,
 * not per handler. Pod-local by design (see module doc).
 */
const sharedPreAuthLimiter = new PreAuthRateLimiter();

export async function authenticateRequest({
  request,
  auth,
  preAuthLimiter = sharedPreAuthLimiter,
  now = () => new Date(),
}: {
  request: Request;
  auth: IngestAuthenticator;
  preAuthLimiter?: PreAuthRateLimiter;
  now?: () => Date;
}): Promise<AuthenticatedSource | Response> {
  const refuse = (reason: string) =>
    refuseUnauthenticated({
      limiter: preAuthLimiter,
      ip: clientIpForLimits({
        headers: request.headers,
        trustedProxyHops: trustedProxyHopsFromEnv(),
      }),
      now: now(),
      reason,
    });

  const token = extractIngestToken({
    authorization: request.headers.get("authorization"),
    checkstackToken: request.headers.get("x-checkstack-token"),
  });
  if (!token) return refuse("missing ckls_ source token");

  let verdict;
  try {
    verdict = await auth.verify(token);
  } catch (error) {
    // The token was not checked: the sender comes again, nothing counts as wrong.
    if (error instanceof TooManyLookupsError) return rateLimited(1);
    throw error;
  }
  if (!verdict.ok) return refuse(unauthorizedMessage(verdict.reason));
  return { streamId: verdict.streamId, tokenId: verdict.tokenId };
}

/**
 * Human-actionable 401 bodies. The `unknown` case explicitly covers the
 * freshly-minted-token race: negative (unknown-token) verdicts are cached
 * per pod for up to 60 seconds, so a token minted moments ago can be
 * rejected briefly even though it is valid - the operator's correct move is
 * to retry, not to rotate the token. Exported for the endpoint tests.
 */
export function unauthorizedMessage(reason: "unknown" | "revoked"): string {
  if (reason === "revoked") {
    return "token has been revoked; mint a new token for this stream";
  }
  return (
    "unknown token. If this token was minted within the last minute it may " +
    "still be propagating - retry in up to 60 seconds. Otherwise verify the " +
    "token value and that its stream still exists."
  );
}
