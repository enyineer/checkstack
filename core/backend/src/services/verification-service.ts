import crypto from "node:crypto";
import type { CacheProvider } from "@checkstack/cache-api";
import {
  VERIFICATION_CODE_LENGTH,
  VERIFICATION_DEFAULT_MAX_ATTEMPTS,
  VERIFICATION_DEFAULT_TTL_MS,
  VERIFICATION_ISSUES_PER_SUBJECT_PER_HOUR,
  VERIFICATION_ISSUES_PER_USER_PER_HOUR,
  VerificationIssueInputSchema,
  buildVerificationMessage,
  normalizeVerificationCode,
  type Logger,
  type VerificationChallengeInfo,
  type VerificationConfirmResult,
  type VerificationIssueResult,
  type VerificationService,
} from "@checkstack/backend-api";

/** How long audit events are kept. */
export const VERIFICATION_EVENT_RETENTION_MS = 90 * 24 * 3_600_000;
/** Fixed window of the issue rate limits. */
export const VERIFICATION_RATE_WINDOW_MS = 3_600_000;

/** What the audit trail records. The code itself is never part of it. */
export type VerificationEventKind =
  | "issued"
  | "confirmed"
  | "wrong-code"
  | "locked"
  | "expired"
  | "not-yours"
  | "rate-limited";

export interface StoredChallenge {
  id: string;
  purpose: string;
  subject: string;
  userId: string;
  codeHash: string;
  context: Record<string, string>;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
}

export interface VerificationEvent {
  challengeId: string | null;
  purpose: string;
  subject: string;
  userId: string;
  event: VerificationEventKind;
  at: Date;
}

/** Durable storage of challenges and the audit trail (Postgres in production). */
export interface VerificationStore {
  /** Insert, replacing the open challenge of the same (purpose, subject, user). */
  upsertChallenge(challenge: StoredChallenge): Promise<void>;
  findChallenge(args: { id: string }): Promise<StoredChallenge | undefined>;
  /**
   * Atomically spend one attempt. Returns the attempts used after this one,
   * or `undefined` when none are left (or the challenge is gone).
   */
  spendAttempt(args: { id: string }): Promise<number | undefined>;
  /** Delete a challenge; `true` only for the one caller that deleted it. */
  consumeChallenge(args: { id: string }): Promise<boolean>;
  deleteExpiredChallenges(args: { now: Date }): Promise<number>;
  appendEvent(event: VerificationEvent): Promise<void>;
  deleteEventsBefore(args: { cutoff: Date }): Promise<number>;
}

interface RateWindow {
  count: number;
  windowStart: number;
}

/**
 * Fixed-window counters on the SHARED platform cache, so a limit holds across
 * every pod (a Redis backend makes it cluster-wide). The cache has no atomic
 * increment, so concurrent issues can overshoot by the number of requests in
 * flight; that is acceptable for anti-spam limits. The security-relevant limit
 * (wrong guesses per challenge) is enforced atomically in Postgres instead.
 */
export function createIssueRateLimiter({
  getCache,
  windowMs = VERIFICATION_RATE_WINDOW_MS,
}: {
  getCache: () => CacheProvider;
  windowMs?: number;
}) {
  const read = async ({ key, now }: { key: string; now: number }) => {
    const stored = await getCache().get<RateWindow>(key);
    if (!stored || now - stored.windowStart >= windowMs) {
      return { count: 0, windowStart: now };
    }
    return stored;
  };

  return {
    /**
     * Count one issue against every limit, or none when any is exhausted.
     * Returns how long to wait when refused.
     */
    async take({
      limits,
      now,
    }: {
      limits: Array<{ key: string; max: number }>;
      now: Date;
    }): Promise<{ allowed: true } | { allowed: false; retryAfterMs: number }> {
      const nowMs = now.getTime();
      const windows = await Promise.all(
        limits.map(async (limit) => ({
          limit,
          window: await read({ key: limit.key, now: nowMs }),
        })),
      );
      const exhausted = windows.filter(
        ({ limit, window }) => window.count >= limit.max,
      );
      if (exhausted.length > 0) {
        const retryAfterMs = Math.max(
          ...exhausted.map(({ window }) => window.windowStart + windowMs - nowMs),
        );
        return { allowed: false, retryAfterMs: Math.max(1000, retryAfterMs) };
      }
      await Promise.all(
        windows.map(({ limit, window }) =>
          getCache().set<RateWindow>(
            limit.key,
            { count: window.count + 1, windowStart: window.windowStart },
            Math.max(1000, window.windowStart + windowMs - nowMs),
          ),
        ),
      );
      return { allowed: true };
    },
  };
}

/** HMAC-SHA256 of the code under the server pepper, bound to the challenge id. */
export function hashVerificationCode({
  pepper,
  challengeId,
  code,
}: {
  pepper: Buffer;
  challengeId: string;
  code: string;
}): string {
  return crypto
    .createHmac("sha256", pepper)
    .update(`${challengeId}:${code}`)
    .digest("hex");
}

/**
 * The pepper: a key derived from `ENCRYPTION_MASTER_KEY`, so a database dump
 * alone cannot brute-force stored codes. Rotating the master key invalidates
 * the open challenges (they live minutes), nothing else.
 */
export function deriveVerificationPepper({
  masterKeyHex,
}: {
  masterKeyHex: string;
}): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(masterKeyHex, "hex"),
      Buffer.alloc(0),
      "checkstack.verification-code.v1",
      32,
    ),
  );
}

function randomCode(): string {
  return crypto
    .randomInt(0, 10 ** VERIFICATION_CODE_LENGTH)
    .toString()
    .padStart(VERIFICATION_CODE_LENGTH, "0");
}

function hashesEqual({ a, b }: { a: string; b: string }): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export interface VerificationServiceImpl extends VerificationService {
  /** Delete expired challenges and old audit events (the sweep job). */
  sweep(): Promise<{ challenges: number; events: number }>;
}

export function createVerificationService({
  store,
  getCache,
  pepper,
  logger,
  now = () => new Date(),
  generateCode = randomCode,
  generateId = () => crypto.randomUUID(),
}: {
  store: VerificationStore;
  /** The shared platform cache, scoped to this service. */
  getCache: () => CacheProvider;
  pepper: Buffer;
  logger: Logger;
  now?: () => Date;
  generateCode?: () => string;
  generateId?: () => string;
}): VerificationServiceImpl {
  const limiter = createIssueRateLimiter({ getCache });

  const audit = async (event: Omit<VerificationEvent, "at">): Promise<void> => {
    logger.info(
      `[verification] ${event.event} purpose=${event.purpose} user=${event.userId}${event.challengeId ? ` challenge=${event.challengeId}` : ""}`,
    );
    await store.appendEvent({ ...event, at: now() });
  };

  return {
    async issue(rawInput): Promise<VerificationIssueResult> {
      const input = VerificationIssueInputSchema.parse(rawInput);
      const issuedAt = now();
      const rate = await limiter.take({
        now: issuedAt,
        limits: [
          {
            key: `issue:user:${input.userId}`,
            max: VERIFICATION_ISSUES_PER_USER_PER_HOUR,
          },
          {
            key: `issue:subject:${input.purpose}:${input.subject}`,
            max: VERIFICATION_ISSUES_PER_SUBJECT_PER_HOUR,
          },
        ],
      });
      if (!rate.allowed) {
        await audit({
          challengeId: null,
          purpose: input.purpose,
          subject: input.subject,
          userId: input.userId,
          event: "rate-limited",
        });
        return {
          ok: false,
          reason: "rate-limited",
          retryAfterMs: rate.retryAfterMs,
        };
      }

      const ttlMs = input.ttlMs ?? VERIFICATION_DEFAULT_TTL_MS;
      const challengeId = generateId();
      const code = generateCode();
      const expiresAt = new Date(issuedAt.getTime() + ttlMs);
      await store.upsertChallenge({
        id: challengeId,
        purpose: input.purpose,
        subject: input.subject,
        userId: input.userId,
        codeHash: hashVerificationCode({ pepper, challengeId, code }),
        context: input.context ?? {},
        attempts: 0,
        maxAttempts: input.maxAttempts ?? VERIFICATION_DEFAULT_MAX_ATTEMPTS,
        expiresAt,
      });
      await audit({
        challengeId,
        purpose: input.purpose,
        subject: input.subject,
        userId: input.userId,
        event: "issued",
      });
      return {
        ok: true,
        challengeId,
        code,
        expiresAt,
        message: buildVerificationMessage({
          requester: input.requester,
          action: input.action,
          code,
          ttlMs,
        }),
      };
    },

    async confirm({
      userId,
      purpose,
      challengeId,
      code,
    }): Promise<VerificationConfirmResult> {
      const challenge = await store.findChallenge({ id: challengeId });
      if (!challenge || challenge.purpose !== purpose) {
        return { ok: false, reason: "not-found" };
      }
      const base = {
        challengeId,
        purpose,
        subject: challenge.subject,
        userId,
      };
      if (challenge.userId !== userId) {
        await audit({ ...base, event: "not-yours" });
        return { ok: false, reason: "not-yours" };
      }
      if (challenge.expiresAt.getTime() <= now().getTime()) {
        await audit({ ...base, event: "expired" });
        return { ok: false, reason: "expired" };
      }
      // Spend the attempt BEFORE comparing, atomically: concurrent guesses
      // can never exceed maxAttempts comparisons in total.
      const used = await store.spendAttempt({ id: challengeId });
      if (used === undefined) return { ok: false, reason: "locked" };

      const typed = normalizeVerificationCode({ code });
      const matches =
        /^\d+$/.test(typed) &&
        hashesEqual({
          a: hashVerificationCode({ pepper, challengeId, code: typed }),
          b: challenge.codeHash,
        });
      if (matches) {
        // Single use: only the caller that deletes the row wins a replay race.
        if (!(await store.consumeChallenge({ id: challengeId }))) {
          return { ok: false, reason: "not-found" };
        }
        await audit({ ...base, event: "confirmed" });
        return { ok: true, subject: challenge.subject, context: challenge.context };
      }

      const attemptsLeft = Math.max(0, challenge.maxAttempts - used);
      await audit({ ...base, event: attemptsLeft === 0 ? "locked" : "wrong-code" });
      return attemptsLeft === 0
        ? { ok: false, reason: "locked" }
        : { ok: false, reason: "wrong", attemptsLeft };
    },

    async inspect({
      userId,
      purpose,
      challengeId,
    }): Promise<VerificationChallengeInfo | undefined> {
      const challenge = await store.findChallenge({ id: challengeId });
      if (!challenge || challenge.purpose !== purpose) return undefined;
      if (challenge.userId !== userId) return { status: "not-yours" };
      const attemptsLeft = challenge.maxAttempts - challenge.attempts;
      if (challenge.expiresAt.getTime() <= now().getTime() || attemptsLeft <= 0) {
        return undefined;
      }
      return {
        status: "pending",
        subject: challenge.subject,
        context: challenge.context,
        expiresAt: challenge.expiresAt,
        attemptsLeft,
      };
    },

    async sweep() {
      const at = now();
      const challenges = await store.deleteExpiredChallenges({ now: at });
      const events = await store.deleteEventsBefore({
        cutoff: new Date(at.getTime() - VERIFICATION_EVENT_RETENTION_MS),
      });
      return { challenges, events };
    },
  };
}

/** In-memory store for tests and single-process tooling. */
export function createMemoryVerificationStore(): VerificationStore & {
  challenges: Map<string, StoredChallenge>;
  events: VerificationEvent[];
} {
  const challenges = new Map<string, StoredChallenge>();
  const events: VerificationEvent[] = [];
  return {
    challenges,
    events,
    async upsertChallenge(challenge) {
      for (const [id, existing] of challenges) {
        if (
          existing.purpose === challenge.purpose &&
          existing.subject === challenge.subject &&
          existing.userId === challenge.userId
        ) {
          challenges.delete(id);
        }
      }
      challenges.set(challenge.id, { ...challenge });
    },
    async findChallenge({ id }) {
      const found = challenges.get(id);
      return found ? { ...found } : undefined;
    },
    async spendAttempt({ id }) {
      const found = challenges.get(id);
      if (!found || found.attempts >= found.maxAttempts) return;
      found.attempts += 1;
      return found.attempts;
    },
    async consumeChallenge({ id }) {
      return challenges.delete(id);
    },
    async deleteExpiredChallenges({ now }) {
      let removed = 0;
      for (const [id, challenge] of challenges) {
        if (challenge.expiresAt.getTime() <= now.getTime()) {
          challenges.delete(id);
          removed += 1;
        }
      }
      return removed;
    },
    async appendEvent(event) {
      events.push(event);
    },
    async deleteEventsBefore({ cutoff }) {
      const before = events.length;
      const kept = events.filter((event) => event.at >= cutoff);
      events.splice(0, events.length, ...kept);
      return before - kept.length;
    },
  };
}
