/**
 * OAuth flow state helpers: a signed, expiring `state` that binds an OAuth
 * round trip to one user and purpose, and the same-site return-URL guard.
 *
 * There is no generic OAuth handler here: a plugin that links accounts by OAuth
 * (a notification channel) describes its provider (`StrategyOAuthConfig` in
 * `@checkstack/notification-backend-api`) and the owning platform plugin runs
 * the flow with these helpers.
 *
 * @module @checkstack/backend-api/oauth-handler
 */

import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Signed OAuth state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * How long a signed OAuth `state` stays valid. Covers a user reading the
 * provider's consent screen; a stale state just means "start linking again".
 */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** Domain-separation label for the state-signing key. */
const OAUTH_STATE_KEY_LABEL = "checkstack.oauth-state.v1";

/**
 * Resolve the server secret OAuth state is signed with. Every pod shares the
 * same env, so a state minted on one pod verifies on any other. Prefers
 * `BETTER_AUTH_SECRET`, falling back to `ENCRYPTION_MASTER_KEY` (both are
 * required for a working deployment).
 */
export function resolveOAuthStateSecret(
  env: Record<string, string | undefined> = process.env,
): string {
  const secret = env.BETTER_AUTH_SECRET || env.ENCRYPTION_MASTER_KEY;
  if (!secret) {
    throw new Error(
      "OAuth state signing requires BETTER_AUTH_SECRET (or ENCRYPTION_MASTER_KEY) to be set",
    );
  }
  return secret;
}

const OAuthStatePayloadSchema = z.object({
  v: z.literal(1),
  /** User the flow was started for. */
  uid: z.string().min(1),
  /** Sanitized same-site return path. */
  ret: z.string(),
  /** What the state is for (e.g. the strategy id); must match on verify. */
  p: z.string(),
  /** Random nonce (makes every state unique). */
  n: z.string().min(16),
  /** Expiry, epoch milliseconds. */
  exp: z.number().int(),
});

function stateMac({ secret, body }: { secret: string; body: string }): Buffer {
  // Derive a purpose-bound subkey from the deployment secret with HKDF so the
  // raw secret is never used directly as the MAC key.
  const key = Buffer.from(
    hkdfSync("sha256", secret, Buffer.alloc(0), OAUTH_STATE_KEY_LABEL, 32),
  );
  return createHmac("sha256", key).update(body).digest();
}

/**
 * Mint a signed, expiring OAuth `state` that binds the flow to `userId` and
 * `purpose`. The return URL is sanitized before it is embedded.
 */
export function signOAuthState({
  userId,
  returnUrl,
  purpose,
  defaultReturnUrl,
  secret = resolveOAuthStateSecret(),
  now = Date.now(),
  ttlMs = OAUTH_STATE_TTL_MS,
}: {
  userId: string;
  returnUrl: string | undefined;
  purpose: string;
  defaultReturnUrl: string;
  secret?: string;
  now?: number;
  ttlMs?: number;
}): string {
  const payload: z.infer<typeof OAuthStatePayloadSchema> = {
    v: 1,
    uid: userId,
    ret: sanitizeOAuthReturnUrl({ returnUrl, fallback: defaultReturnUrl }),
    p: purpose,
    n: randomBytes(16).toString("base64url"),
    exp: now + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${stateMac({ secret, body }).toString("base64url")}`;
}

/**
 * Verify a signed OAuth `state`. Returns the bound user + sanitized return URL,
 * or `undefined` for anything forged, tampered, expired, malformed, or minted
 * for a different `purpose` (including the legacy unsigned base64 format).
 */
export function verifyOAuthState({
  state,
  purpose,
  defaultReturnUrl,
  secret = resolveOAuthStateSecret(),
  now = Date.now(),
}: {
  state: string;
  purpose: string;
  defaultReturnUrl: string;
  secret?: string;
  now?: number;
}): { userId: string; returnUrl: string } | undefined {
  const dot = state.indexOf(".");
  if (dot <= 0 || dot !== state.lastIndexOf(".")) return undefined;
  const body = state.slice(0, dot);
  const presented = Buffer.from(state.slice(dot + 1), "base64url");
  const expected = stateMac({ secret, body });
  if (
    presented.length !== expected.length ||
    !timingSafeEqual(presented, expected)
  ) {
    return undefined;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = OAuthStatePayloadSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  if (parsed.data.p !== purpose || parsed.data.exp <= now) return undefined;
  return {
    userId: parsed.data.uid,
    returnUrl: sanitizeOAuthReturnUrl({
      returnUrl: parsed.data.ret,
      fallback: defaultReturnUrl,
    }),
  };
}

/** Throwaway origin used only to resolve a relative return path. */
const RETURN_URL_PROBE_ORIGIN = "http://return-url.invalid";

/**
 * Accept a post-OAuth return URL only when it is a same-site RELATIVE path:
 * starts with a single `/` (not `//`), contains no backslash or control
 * character, and resolves to the same origin (so `/@evil.com`-style or
 * scheme tricks cannot leave the site). Anything else yields `fallback`.
 * Returns the normalized `path?query#hash`.
 */
export function sanitizeOAuthReturnUrl({
  returnUrl,
  fallback,
}: {
  returnUrl: string | undefined | null;
  fallback: string;
}): string {
  if (typeof returnUrl !== "string" || returnUrl.length === 0) return fallback;
  if (!returnUrl.startsWith("/") || returnUrl.startsWith("//")) return fallback;
  if (returnUrl.includes("\\")) return fallback;
  // eslint-disable-next-line no-control-regex -- rejecting control chars is the point
  if (/[\u0000-\u001F\u007F]/.test(returnUrl)) return fallback;
  let resolved: URL;
  try {
    resolved = new URL(returnUrl, RETURN_URL_PROBE_ORIGIN);
  } catch {
    return fallback;
  }
  if (resolved.origin !== RETURN_URL_PROBE_ORIGIN) return fallback;
  if (resolved.username || resolved.password) return fallback;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}
