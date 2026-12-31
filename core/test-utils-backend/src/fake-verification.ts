import { randomUUID } from "node:crypto";
import {
  normalizeVerificationCode,
  type VerificationIssueInput,
  type VerificationService,
} from "@checkstack/backend-api";

interface FakeChallenge {
  input: VerificationIssueInput;
  code: string;
  attempts: number;
  expiresAt: Date;
}

export type FakeVerificationService = VerificationService & {
  challenges: Map<string, FakeChallenge>;
  /** Every issued code, as a delivery would carry it. */
  issued: Array<{ challengeId: string; code: string; input: VerificationIssueInput }>;
};

/**
 * In-memory stand-in for `coreServices.verification` with its contract:
 * user- and purpose-bound, single use, attempt-limited, re-issue of the same
 * (purpose, subject, user) replaces the open code, and the per-user /
 * per-subject issue limits (5 and 3 per window). The real service (hashing,
 * shared-cache rate limits, audit) is tested in core/backend.
 */
export function createFakeVerificationService({
  now = () => new Date(),
  rateLimited = false,
  perUserLimit = 5,
  perSubjectLimit = 3,
}: {
  now?: () => Date;
  /** Refuse every issue (as if the limit was already reached). */
  rateLimited?: boolean;
  perUserLimit?: number;
  perSubjectLimit?: number;
} = {}): FakeVerificationService {
  const challenges = new Map<string, FakeChallenge>();
  const issued: FakeVerificationService["issued"] = [];
  const perUser = new Map<string, number>();
  const perSubject = new Map<string, number>();
  let counter = 0;
  return {
    challenges,
    issued,
    async issue(input) {
      const subjectKey = `${input.purpose}:${input.subject}`;
      if (
        rateLimited ||
        (perUser.get(input.userId) ?? 0) >= perUserLimit ||
        (perSubject.get(subjectKey) ?? 0) >= perSubjectLimit
      ) {
        return { ok: false, reason: "rate-limited", retryAfterMs: 120_000 };
      }
      perUser.set(input.userId, (perUser.get(input.userId) ?? 0) + 1);
      perSubject.set(subjectKey, (perSubject.get(subjectKey) ?? 0) + 1);
      for (const [id, open] of challenges) {
        if (
          open.input.purpose === input.purpose &&
          open.input.subject === input.subject &&
          open.input.userId === input.userId
        ) {
          challenges.delete(id);
        }
      }
      const challengeId = randomUUID();
      const code = String(100_000 + ++counter);
      const expiresAt = new Date(now().getTime() + (input.ttlMs ?? 600_000));
      challenges.set(challengeId, { input, code, attempts: 0, expiresAt });
      issued.push({ challengeId, code, input });
      return { ok: true, challengeId, code, expiresAt, message: `code ${code}` };
    },
    async confirm({ userId, purpose, challengeId, code }) {
      const open = challenges.get(challengeId);
      if (!open || open.input.purpose !== purpose) {
        return { ok: false, reason: "not-found" };
      }
      if (open.input.userId !== userId) return { ok: false, reason: "not-yours" };
      if (open.expiresAt <= now()) return { ok: false, reason: "expired" };
      const max = open.input.maxAttempts ?? 5;
      if (open.attempts >= max) return { ok: false, reason: "locked" };
      open.attempts += 1;
      if (normalizeVerificationCode({ code }) === open.code) {
        challenges.delete(challengeId);
        return {
          ok: true,
          subject: open.input.subject,
          context: open.input.context ?? {},
        };
      }
      const attemptsLeft = max - open.attempts;
      return attemptsLeft === 0
        ? { ok: false, reason: "locked" }
        : { ok: false, reason: "wrong", attemptsLeft };
    },
    async inspect({ userId, purpose, challengeId }) {
      const open = challenges.get(challengeId);
      if (!open || open.input.purpose !== purpose) return;
      if (open.input.userId !== userId) return { status: "not-yours" };
      const attemptsLeft = (open.input.maxAttempts ?? 5) - open.attempts;
      if (open.expiresAt <= now() || attemptsLeft <= 0) return;
      return {
        status: "pending",
        subject: open.input.subject,
        context: open.input.context ?? {},
        expiresAt: open.expiresAt,
        attemptsLeft,
      };
    },
  };
}
