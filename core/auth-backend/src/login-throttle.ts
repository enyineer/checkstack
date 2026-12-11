import { prefixPattern } from "@checkstack/backend-api";
import { and, eq, like, lt } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import { checkRateLimit, windowStartFor } from "./rate-limit";

/**
 * Per-subject (e.g. per-username) login throttle for auth strategies that
 * verify credentials themselves (LDAP). Counts FAILED attempts in a fixed
 * window on the shared `ai_rate_limit` table, so the cap holds across every
 * pod (state-and-scale: never an in-memory limiter).
 *
 * The limits are deliberately generous: a real user mistyping a password a few
 * times is never locked out, while an online password-guessing run against a
 * single account is capped at a handful of tries per minute.
 */
export const LOGIN_THROTTLE_MAX_FAILURES = 30;
export const LOGIN_THROTTLE_WINDOW_SECONDS = 15 * 60;

const KEY_PREFIX = "login-throttle:";

/** Keep throttle rows for a day after their window started, then prune. */
export const LOGIN_THROTTLE_ROW_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Build the counter key. The subject is normalized (trimmed, lower-cased) so
 * `Alice` and `alice ` share one counter; the strategy id keeps strategies
 * apart.
 */
export function loginThrottleKey({
  strategyId,
  subject,
}: {
  strategyId: string;
  subject: string;
}): string {
  return `${KEY_PREFIX}${strategyId}:${subject.trim().toLowerCase()}`;
}

/** Whether a further attempt is allowed (read-only, does not count). */
export async function isLoginAllowed({
  db,
  key,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  key: string;
  now?: Date;
}): Promise<boolean> {
  const windowStart = windowStartFor({
    now,
    windowSeconds: LOGIN_THROTTLE_WINDOW_SECONDS,
  });
  const rows = await db
    .select({ count: schema.aiRateLimit.count })
    .from(schema.aiRateLimit)
    .where(
      and(
        eq(schema.aiRateLimit.key, key),
        eq(schema.aiRateLimit.windowStart, windowStart),
      ),
    )
    .limit(1);
  const count = rows[0]?.count ?? 0;
  return count < LOGIN_THROTTLE_MAX_FAILURES;
}

/**
 * Count one failed attempt. Returns whether the subject may still try again in
 * the current window.
 */
export async function recordLoginFailure({
  db,
  key,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  key: string;
  now?: Date;
}): Promise<boolean> {
  const result = await checkRateLimit({
    db,
    key,
    max: LOGIN_THROTTLE_MAX_FAILURES,
    windowSeconds: LOGIN_THROTTLE_WINDOW_SECONDS,
    now,
  });
  return result.count < LOGIN_THROTTLE_MAX_FAILURES;
}

/** Delete throttle rows whose window is long over (idempotent, shared DB). */
export async function pruneExpiredLoginThrottleRows({
  db,
  now = Date.now(),
}: {
  db: SafeDatabase<typeof schema>;
  now?: number;
}): Promise<{ deletedCount: number }> {
  const cutoff = new Date(now - LOGIN_THROTTLE_ROW_TTL_MS);
  const deleted = await db
    .delete(schema.aiRateLimit)
    .where(
      and(
        like(schema.aiRateLimit.key, prefixPattern(KEY_PREFIX)),
        lt(schema.aiRateLimit.windowStart, cutoff),
      ),
    )
    .returning({ key: schema.aiRateLimit.key });
  return { deletedCount: deleted.length };
}
