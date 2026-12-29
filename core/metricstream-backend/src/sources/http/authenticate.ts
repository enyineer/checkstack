/**
 * Shared request authentication for the push ingest HTTP handlers: extract the
 * `ckms_` token from the `Authorization: Bearer` or `X-Checkstack-Token` header
 * and verify it. Returns the resolved stream + token, or a ready 401/429 Response.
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
import { extractIngestToken } from "@checkstack/metricstream-common";
import {
  PreAuthRateLimiter,
  rateLimited,
  refuseUnauthenticated,
  TooManyLookupsError,
  type IngestAuthenticator,
} from "@checkstack/ingest-utils";

export interface AuthenticatedSource {
  streamId: string;
  tokenId: string;
}

/**
 * Process-wide pre-auth limiter shared by every push ingest handler on this pod,
 * so failure budgets are counted per IP across all endpoints. Pod-local by
 * design (see module doc).
 */
const sharedPreAuthLimiter = new PreAuthRateLimiter();

export async function authenticateRequest({
  request,
  auth,
  recordPushSeen,
  preAuthLimiter = sharedPreAuthLimiter,
  now = () => new Date(),
}: {
  request: Request;
  auth: IngestAuthenticator;
  /**
   * Fire-and-forget last-seen stamp for the verified push instance (the platform
   * throttles it). `tokenId` is the source instance id for push tokens. Called
   * only on a verified ingest; a throw here must never affect the response, so
   * the caller passes a callback that swallows its own errors.
   */
  recordPushSeen?: (tokenId: string) => void;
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
  if (!token) return refuse("missing ckms_ source token");

  let verdict;
  try {
    verdict = await auth.verify(token);
  } catch (error) {
    // The token was not checked: the sender comes again, nothing counts as wrong.
    if (error instanceof TooManyLookupsError) return rateLimited(1);
    throw error;
  }
  if (!verdict.ok) return refuse(unauthorizedMessage(verdict.reason));
  // `resourceId` is the stream id, `tokenId` the push source instance id.
  recordPushSeen?.(verdict.tokenId);
  return { streamId: verdict.resourceId, tokenId: verdict.tokenId };
}

/**
 * Human-actionable 401 bodies. The `unknown` case explicitly covers the
 * freshly-minted-token race: negative verdicts are cached per pod for up to the
 * negative TTL, so a token minted moments ago can be rejected briefly even
 * though it is valid - the operator's correct move is to retry, not to rotate.
 * Exported for the endpoint tests.
 */
export function unauthorizedMessage(reason: "unknown" | "revoked"): string {
  if (reason === "revoked") {
    return "token has been revoked; mint a new token for this stream";
  }
  return (
    "unknown token. If this token was minted within the last minute it may " +
    "still be propagating - retry shortly. Otherwise verify the token value " +
    "and that its stream still exists."
  );
}
