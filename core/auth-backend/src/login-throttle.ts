import { prefixPattern } from "@checkstack/backend-api";
import { and, eq, gt, like, lt, or, sql } from "drizzle-orm";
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
/** Every kind of counter kept in the table. */
const COUNTER_PREFIXES = [KEY_PREFIX, "dcr:"];

/** Keep counter rows for at least a day after their window started. */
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

/**
 * Take one attempt BEFORE the password is checked. A check that only reads the
 * counter lets any number of parallel attempts through before the first failure
 * is written; here the count and the decision are one statement, so no more
 * than the cap can be under way or failed in a window. Give the attempt back
 * with {@link releaseLoginAttempt} unless the password turned out to be wrong.
 */
export async function reserveLoginAttempt({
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
    .insert(schema.aiRateLimit)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [schema.aiRateLimit.key, schema.aiRateLimit.windowStart],
      set: { count: sql`${schema.aiRateLimit.count} + 1` },
      setWhere: lt(schema.aiRateLimit.count, LOGIN_THROTTLE_MAX_FAILURES),
    })
    .returning({ count: schema.aiRateLimit.count });
  // At the cap the update matches no row, so nothing comes back.
  return rows.length > 0;
}

/** Give back an attempt that was not a wrong password (never below zero). */
export async function releaseLoginAttempt({
  db,
  key,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  key: string;
  now?: Date;
}): Promise<void> {
  const windowStart = windowStartFor({
    now,
    windowSeconds: LOGIN_THROTTLE_WINDOW_SECONDS,
  });
  await db
    .update(schema.aiRateLimit)
    .set({ count: sql`${schema.aiRateLimit.count} - 1` })
    .where(
      and(
        eq(schema.aiRateLimit.key, key),
        eq(schema.aiRateLimit.windowStart, windowStart),
        gt(schema.aiRateLimit.count, 0),
      ),
    );
}

/**
 * Delete counter rows of every kind (sign-in attempts, client registrations)
 * whose window is long over (idempotent, shared DB).
 */
export async function pruneExpiredRateLimitRows({
  db,
  longestWindowSeconds,
  now = Date.now(),
}: {
  db: SafeDatabase<typeof schema>;
  /** The longest window anybody counts in: younger rows may still be live. */
  longestWindowSeconds: number;
  now?: number;
}): Promise<{ deletedCount: number }> {
  const cutoff = new Date(
    now - Math.max(LOGIN_THROTTLE_ROW_TTL_MS, longestWindowSeconds * 1000),
  );
  const deleted = await db
    .delete(schema.aiRateLimit)
    .where(
      and(
        or(
          ...COUNTER_PREFIXES.map((prefix) =>
            like(schema.aiRateLimit.key, prefixPattern(prefix)),
          ),
        ),
        lt(schema.aiRateLimit.windowStart, cutoff),
      ),
    )
    .returning({ key: schema.aiRateLimit.key });
  return { deletedCount: deleted.length };
}
