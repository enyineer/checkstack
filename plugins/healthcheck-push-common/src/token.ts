/**
 * Browser-safe FORMAT half of the push-check token scheme. The crypto half
 * (minting + hashing) lives in healthcheck-push-backend.
 *
 * A token is 128 bits of randomness encoded as 22 base64url characters. It
 * authenticates a monitored job to exactly one assignment slice
 * (configuration x system x environment). It carries no hint about what it
 * belongs to, so a leaked URL reveals nothing.
 */

import { trimTrailingSlashes } from "@checkstack/common";

/** The single URL segment (below `/api/`) every push endpoint is mounted at. */
export const PUSH_API_SEGMENT = "push";

/** Path prefix of the public ping endpoint. */
export const PUSH_API_PATH = `/api/${PUSH_API_SEGMENT}`;

/** Exact shape of a push token (22 base64url chars = 128 bits). */
export const PUSH_TOKEN_PATTERN = /^[\w-]{22}$/;

/** Whether a string has the shape of a push token (no auth implied). */
export function isPushTokenShape(value: string): boolean {
  return PUSH_TOKEN_PATTERN.test(value);
}

/** The qualified strategy id push checks are stored under. */
export const PUSH_STRATEGY_ID = "healthcheck-push.push";

/**
 * Placeholder shown in snippets where the real token is not retrievable (the
 * token is displayed once, at creation or rotation).
 */
export const PUSH_TOKEN_PLACEHOLDER = "<your-push-token>";

/** Ping URL for a token on a given origin. */
export function buildPushUrl({
  origin,
  token,
  action,
}: {
  origin: string;
  token: string;
  action?: "start" | "fail";
}): string {
  const base = `${trimTrailingSlashes(origin)}${PUSH_API_PATH}/${token}`;
  return action ? `${base}/${action}` : base;
}
