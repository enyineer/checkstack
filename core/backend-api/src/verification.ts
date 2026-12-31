import { z } from "zod";
import type { Text } from "@checkstack/common";

/**
 * Generic verification codes (`coreServices.verification`).
 *
 * A plugin proves that the signed-in user controls something outside
 * Checkstack (a chat account, a Backstage identity, a webhook room, a phone
 * number) by sending a 6-digit code there and asking the user to type it back.
 * The service issues, stores (hashed), expires, rate-limits and audits the
 * codes; the CALLER delivers the code, so the service knows nothing about
 * channels.
 *
 * ```ts
 * const issued = await verification.issue({
 *   userId: user.id,
 *   purpose: "notification.identity",
 *   subject: "backstage:user:default/jane",
 *   requester: { name: user.name, email: user.email },
 *   action: "send Checkstack alerts to this Backstage user",
 * });
 * if (!issued.ok) return { status: "rate-limited", retryAfterMs: issued.retryAfterMs };
 * const text = resolveText(issued.message); // deliver this to the subject yourself
 *
 * // later, from the same signed-in user:
 * const result = await verification.confirm({
 *   userId: user.id,
 *   purpose: "notification.identity",
 *   challengeId: issued.challengeId,
 *   code: input.code,
 * });
 * if (result.ok) logger.info(`Confirmed ${result.subject}`);
 * ```
 */

/** Code length: 6 digits. */
export const VERIFICATION_CODE_LENGTH = 6;
/** Default lifetime of a code. */
export const VERIFICATION_DEFAULT_TTL_MS = 10 * 60_000;
/** Shortest allowed lifetime. */
export const VERIFICATION_MIN_TTL_MS = 60_000;
/** Longest allowed lifetime. */
export const VERIFICATION_MAX_TTL_MS = 60 * 60_000;
/** Default number of wrong entries before the challenge locks. */
export const VERIFICATION_DEFAULT_MAX_ATTEMPTS = 5;
/** Upper bound for `maxAttempts`. */
export const VERIFICATION_MAX_ATTEMPTS_LIMIT = 10;
/** Codes one user may request per hour, across purposes. */
export const VERIFICATION_ISSUES_PER_USER_PER_HOUR = 5;
/** Codes one subject may receive per hour, so nobody can spam someone else's inbox. */
export const VERIFICATION_ISSUES_PER_SUBJECT_PER_HOUR = 3;

/** `<pluginId>.<what>`, e.g. `notification.chat-link`. */
export const VerificationPurposeSchema = z
  .string()
  .min(3)
  .max(100)
  .regex(
    /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/,
    "purpose is '<pluginId>.<what>' in lower case",
  );

/** Non-secret display data stored with a challenge (shown on the confirm screen). */
export const VerificationContextSchema = z
  .record(z.string().min(1).max(100), z.string().max(500))
  .refine((value) => Object.keys(value).length <= 20, {
    message: "at most 20 context entries",
  });

export const VerificationIssueInputSchema = z.object({
  /** The signed-in user who will confirm. Nobody else can. */
  userId: z.string().min(1).max(200),
  purpose: VerificationPurposeSchema,
  /**
   * What is being proven, e.g. `slack:U123` or `backstage:user:default/jane`.
   * One active challenge exists per (purpose, subject, user): issuing again
   * replaces the previous code.
   */
  subject: z.string().min(1).max(500),
  /** Who asked, named in the message so a wrong recipient learns who tried. */
  requester: z.object({
    name: z.string().min(1).max(200),
    email: z.string().max(320).optional(),
  }),
  /**
   * What the code allows, completing "<requester> asked to ...", e.g.
   * "link this Slack account to their Checkstack account".
   */
  action: z.string().min(1).max(300),
  context: VerificationContextSchema.optional(),
  ttlMs: z
    .number()
    .int()
    .min(VERIFICATION_MIN_TTL_MS)
    .max(VERIFICATION_MAX_TTL_MS)
    .optional(),
  maxAttempts: z.number().int().min(1).max(VERIFICATION_MAX_ATTEMPTS_LIMIT).optional(),
});
export type VerificationIssueInput = z.input<typeof VerificationIssueInputSchema>;

export type VerificationIssueResult =
  | {
      ok: true;
      challengeId: string;
      /** The plain code. Deliver it, never store or log it. */
      code: string;
      expiresAt: Date;
      /**
       * Ready-to-send text naming the requester (see `buildVerificationMessage`).
       * A {@link Text}: resolve it with `resolveText` before delivering.
       */
      message: Text;
    }
  | {
      ok: false;
      reason: "rate-limited";
      /** When the caller may ask again. */
      retryAfterMs: number;
    };

export interface VerificationConfirmInput {
  userId: string;
  /** Must match the purpose the challenge was issued for. */
  purpose: string;
  challengeId: string;
  /** What the user typed; spaces and dashes are ignored. */
  code: string;
}

export type VerificationConfirmResult =
  | {
      ok: true;
      subject: string;
      context: Record<string, string>;
    }
  | { ok: false; reason: "wrong"; attemptsLeft: number }
  | {
      ok: false;
      /**
       * - `expired`: past its lifetime.
       * - `locked`: too many wrong codes; issue a new one.
       * - `not-yours`: issued for another signed-in user.
       * - `not-found`: unknown, already used, replaced or another purpose.
       */
      reason: "expired" | "locked" | "not-yours" | "not-found";
    };

/** What the confirm screen may show about an open challenge. */
export type VerificationChallengeInfo =
  | {
      status: "pending";
      subject: string;
      context: Record<string, string>;
      expiresAt: Date;
      attemptsLeft: number;
    }
  | { status: "not-yours" };

export interface VerificationService {
  /**
   * Create a code for `userId` to confirm. Replaces any open challenge for the
   * same (purpose, subject, user). The caller delivers `code` / `message`.
   * Throws on invalid input (a programming error), returns `rate-limited`
   * when the user or the subject asked too often.
   */
  issue(input: VerificationIssueInput): Promise<VerificationIssueResult>;
  /**
   * Check a typed code. A correct code consumes the challenge (single use);
   * a wrong one counts toward `maxAttempts`, after which it locks.
   */
  confirm(input: VerificationConfirmInput): Promise<VerificationConfirmResult>;
  /**
   * Read an open challenge for its confirm screen. `undefined` when it is
   * unknown, used, expired, locked or of another purpose.
   */
  inspect(input: {
    userId: string;
    purpose: string;
    challengeId: string;
  }): Promise<VerificationChallengeInfo | undefined>;
}

/** `482913` -> `482 913`, easier to read and type. */
export function formatVerificationCode({ code }: { code: string }): string {
  return code.length === VERIFICATION_CODE_LENGTH
    ? `${code.slice(0, 3)} ${code.slice(3)}`
    : code;
}

/** Strip what people type around a code (spaces, dashes, dots). */
export function normalizeVerificationCode({ code }: { code: string }): string {
  return code.replaceAll(/[\s.-]/g, "");
}

function describeLifetime({ ms }: { ms: number }): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/**
 * The standard verification text. It names who asked, so a person who gets a
 * code they did not expect learns who tried:
 *
 * "Jane Doe (jane@acme.com) asked to link this Slack account to their
 * Checkstack account. Your Checkstack verification code is 482 913. It
 * expires in 10 minutes. If this wasn't you, ignore this message."
 */
export function buildVerificationMessage({
  requester,
  action,
  code,
  ttlMs,
}: {
  requester: { name: string; email?: string };
  action: string;
  code: string;
  ttlMs: number;
}): string {
  const email = requester.email?.trim();
  const who =
    email && email !== requester.name ? `${requester.name} (${email})` : requester.name;
  return `${who} asked to ${action}. Your Checkstack verification code is ${formatVerificationCode({ code })}. It expires in ${describeLifetime({ ms: ttlMs })}. If this wasn't you, ignore this message.`;
}
