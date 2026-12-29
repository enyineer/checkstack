import { z } from "zod";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth/types";
import { loginThrottleKey } from "./login-throttle";

/**
 * Per-EMAIL failure throttle for better-auth's credential sign-in
 * (`POST /api/auth/sign-in/email`).
 *
 * better-auth's own rate limiter keys on the client IP, which (by default)
 * comes from a spoofable `X-Forwarded-For`. This throttle is independent of the
 * IP: it counts FAILED sign-ins per normalized email on the shared Postgres
 * counter from `login-throttle.ts` (30 failures per 15 minutes, the same cap as
 * LDAP), so the limit holds across every pod and every source address.
 *
 * - before: the attempt is taken from the counter in one statement, so parallel
 *   attempts cannot pass the cap together. An email at the cap is refused with
 *   `429` and a generic message. This runs for ANY email, so the response never
 *   reveals whether an account exists.
 * - after: every outcome but a wrong email/password (`401`) gives the attempt
 *   back: successes, validation errors and an unverified-email refusal never
 *   count.
 *
 * Store errors fail OPEN (logged): an auth DB blip must not lock everyone out,
 * and the IP rate limiter still applies.
 */

/** better-auth endpoint path (relative to the `/api/auth` base path). */
export const EMAIL_SIGN_IN_PATH = "/sign-in/email";

/**
 * Throttle namespace for the email/password sign-in. LDAP-style strategies key
 * on an id derived from their kebab-case plugin id, which can never contain
 * `@`, so the two counters can never collide.
 */
const EMAIL_SIGN_IN_STRATEGY_ID = "@email-password";

/** Generic refusal: does not reveal whether the email has an account. */
export const EMAIL_SIGN_IN_THROTTLED_MESSAGE =
  "Too many failed sign-in attempts. Please wait a few minutes and try again.";

const signInBodySchema = z.object({ email: z.string().min(1).max(512) });

interface ThrottleLogger {
  warn: (message: string) => void;
}

/** The shared-counter key for an email (normalized: trimmed, lower-cased). */
export function emailSignInThrottleKey({ email }: { email: string }): string {
  return loginThrottleKey({
    strategyId: EMAIL_SIGN_IN_STRATEGY_ID,
    subject: email,
  });
}

function emailFromBody(body: unknown): string | undefined {
  const parsed = signInBodySchema.safeParse(body);
  return parsed.success ? parsed.data.email : undefined;
}

/** Whether the endpoint's result is a wrong email/password (`401`). */
export function isFailedCredentialSignIn(returned: unknown): boolean {
  return returned instanceof APIError && returned.statusCode === 401;
}

const isThrottleRefusal = (returned: unknown): boolean =>
  returned instanceof APIError && returned.statusCode === 429;

/** Take one attempt before the password check; true when it is refused. */
export async function shouldRefuseEmailSignIn({
  body,
  reserve,
  logger,
}: {
  body: unknown;
  reserve: (key: string) => Promise<boolean>;
  logger: ThrottleLogger;
}): Promise<boolean> {
  const email = emailFromBody(body);
  // No usable email: better-auth's own validation rejects the request.
  if (!email) return false;
  try {
    return !(await reserve(emailSignInThrottleKey({ email })));
  } catch (error) {
    logger.warn(
      `[auth-backend] email sign-in throttle check failed, allowing the attempt: ${String(error)}`,
    );
    return false;
  }
}

/** Give the attempt back unless the sign-in failed on a wrong email/password. */
export async function settleEmailSignIn({
  body,
  returned,
  release,
  logger,
}: {
  body: unknown;
  returned: unknown;
  release: (key: string) => Promise<void>;
  logger: ThrottleLogger;
}): Promise<void> {
  // Our own refusal took no attempt, so there is none to give back.
  if (isFailedCredentialSignIn(returned) || isThrottleRefusal(returned)) return;
  const email = emailFromBody(body);
  if (!email) return;
  try {
    await release(emailSignInThrottleKey({ email }));
  } catch (error) {
    logger.warn(
      `[auth-backend] email sign-in throttle could not give back an attempt: ${String(error)}`,
    );
  }
}

const isEmailSignIn = (ctx: { path?: string }): boolean =>
  ctx.path === EMAIL_SIGN_IN_PATH;

/** The better-auth plugin wiring the throttle into the sign-in endpoint. */
export function createEmailSignInThrottlePlugin({
  reserve,
  release,
  logger,
}: {
  reserve: (key: string) => Promise<boolean>;
  release: (key: string) => Promise<void>;
  logger: ThrottleLogger;
}): BetterAuthPlugin {
  return {
    id: "checkstack-email-sign-in-throttle",
    hooks: {
      before: [
        {
          matcher: isEmailSignIn,
          handler: createAuthMiddleware(async (ctx) => {
            if (
              await shouldRefuseEmailSignIn({
                body: ctx.body,
                reserve,
                logger,
              })
            ) {
              throw new APIError("TOO_MANY_REQUESTS", {
                message: EMAIL_SIGN_IN_THROTTLED_MESSAGE,
              });
            }
          }),
        },
      ],
      after: [
        {
          matcher: isEmailSignIn,
          handler: createAuthMiddleware(async (ctx) => {
            await settleEmailSignIn({
              body: ctx.body,
              returned: ctx.context.returned,
              release,
              logger,
            });
          }),
        },
      ],
    },
  };
}
