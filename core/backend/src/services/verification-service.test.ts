import { describe, expect, it } from "bun:test";
import type { VerificationIssueInput } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  VERIFICATION_EVENT_RETENTION_MS,
  createMemoryVerificationStore,
  createVerificationService,
  deriveVerificationPepper,
  hashVerificationCode,
  issueQuotaVerdict,
} from "./verification-service";

const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as Logger;

const PEPPER = deriveVerificationPepper({ masterKeyHex: "ab".repeat(32) });

function setup() {
  let clock = new Date("2026-12-01T10:00:00Z");
  const now = () => clock;
  const store = createMemoryVerificationStore();
  let codeCounter = 0;
  let idCounter = 0;
  // One store shared by two service instances = two pods on one database.
  const make = () =>
    createVerificationService({
      store,
      pepper: PEPPER,
      logger,
      now,
      generateCode: () => String(123_456 + codeCounter++).padStart(6, "0"),
      generateId: () => `00000000-0000-4000-8000-${String(++idCounter).padStart(12, "0")}`,
    });
  return {
    service: make(),
    otherPod: make(),
    store,
    advance: (ms: number) => {
      clock = new Date(clock.getTime() + ms);
    },
  };
}

const jane = { name: "Jane Doe", email: "jane@acme.com" };

function input(overrides: Partial<VerificationIssueInput> = {}): VerificationIssueInput {
  return {
    userId: "user-jane",
    purpose: "notification.chat-link",
    subject: "slack:U123",
    requester: jane,
    action: "link this Slack account to their Checkstack account",
    ...overrides,
  };
}

async function issueOk(
  service: ReturnType<typeof setup>["service"],
  overrides: Partial<VerificationIssueInput> = {},
) {
  const issued = await service.issue(input(overrides));
  if (!issued.ok) throw new Error("expected issue to succeed");
  return issued;
}

describe("verification service: issue", () => {
  it("returns a 6-digit code, an expiry and a message naming the requester", async () => {
    const { service } = setup();
    const issued = await issueOk(service);
    expect(issued.code).toMatch(/^\d{6}$/);
    expect(issued.expiresAt.toISOString()).toBe("2026-12-01T10:10:00.000Z");
    expect(issued.message).toBe(
      "Jane Doe (jane@acme.com) asked to link this Slack account to their Checkstack account. Your Checkstack verification code is 123 456. It expires in 10 minutes. If this wasn't you, ignore this message.",
    );
  });

  it("stores only a peppered hash, never the code", async () => {
    const { service, store } = setup();
    const issued = await issueOk(service, { context: { displayName: "jane" } });
    const row = store.challenges.get(issued.challengeId);
    expect(row?.codeHash).toBe(
      hashVerificationCode({
        pepper: PEPPER,
        challengeId: issued.challengeId,
        code: issued.code,
      }),
    );
    expect(JSON.stringify(row)).not.toContain(issued.code);
    expect(JSON.stringify(store.events)).not.toContain(issued.code);
  });

  it("re-issuing replaces the previous code for the same purpose, subject and user", async () => {
    const { service } = setup();
    const first = await issueOk(service);
    const second = await issueOk(service);
    expect(
      await service.confirm({
        userId: "user-jane",
        purpose: "notification.chat-link",
        challengeId: first.challengeId,
        code: first.code,
      }),
    ).toEqual({ ok: false, reason: "not-found" });
    expect(
      (
        await service.confirm({
          userId: "user-jane",
          purpose: "notification.chat-link",
          challengeId: second.challengeId,
          code: second.code,
        })
      ).ok,
    ).toBe(true);
  });

  it("rejects invalid input (a programming error) by throwing", async () => {
    const { service } = setup();
    await expect(service.issue(input({ purpose: "NoDot" }))).rejects.toThrow();
    await expect(service.issue(input({ ttlMs: 2 * 3_600_000 }))).rejects.toThrow();
  });
});

describe("verification service: confirm", () => {
  it("accepts the right code once, with spaces, and returns subject and context", async () => {
    const { service } = setup();
    const issued = await issueOk(service, { context: { displayName: "jane" } });
    const typed = `${issued.code.slice(0, 3)} ${issued.code.slice(3)}`;
    expect(
      await service.confirm({
        userId: "user-jane",
        purpose: "notification.chat-link",
        challengeId: issued.challengeId,
        code: typed,
      }),
    ).toEqual({
      ok: true,
      subject: "slack:U123",
      context: { displayName: "jane" },
    });
  });

  it("is single use: a replayed confirm is refused", async () => {
    const { service, otherPod } = setup();
    const issued = await issueOk(service);
    const args = {
      userId: "user-jane",
      purpose: "notification.chat-link",
      challengeId: issued.challengeId,
      code: issued.code,
    };
    const results = await Promise.all([
      service.confirm(args),
      otherPod.confirm(args),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await service.confirm(args)).toEqual({
      ok: false,
      reason: "not-found",
    });
  });

  it("only the user it was issued for may confirm", async () => {
    const { service, store } = setup();
    const issued = await issueOk(service);
    expect(
      await service.confirm({
        userId: "user-mallory",
        purpose: "notification.chat-link",
        challengeId: issued.challengeId,
        code: issued.code,
      }),
    ).toEqual({ ok: false, reason: "not-yours" });
    // The foreign attempt neither consumes nor burns the challenge.
    expect(store.challenges.get(issued.challengeId)?.attempts).toBe(0);
    expect(store.events.at(-1)?.event).toBe("not-yours");
    expect(
      (
        await service.confirm({
          userId: "user-jane",
          purpose: "notification.chat-link",
          challengeId: issued.challengeId,
          code: issued.code,
        })
      ).ok,
    ).toBe(true);
  });

  it("a code of one purpose cannot confirm another", async () => {
    const { service } = setup();
    const issued = await issueOk(service);
    expect(
      await service.confirm({
        userId: "user-jane",
        purpose: "statuspage.subscriber",
        challengeId: issued.challengeId,
        code: issued.code,
      }),
    ).toEqual({ ok: false, reason: "not-found" });
  });

  it("expires after its lifetime", async () => {
    const { service, advance } = setup();
    const issued = await issueOk(service, { ttlMs: 5 * 60_000 });
    advance(5 * 60_000);
    expect(
      await service.confirm({
        userId: "user-jane",
        purpose: "notification.chat-link",
        challengeId: issued.challengeId,
        code: issued.code,
      }),
    ).toEqual({ ok: false, reason: "expired" });
  });

  it("counts wrong codes and locks after maxAttempts, even for the right code", async () => {
    const { service, store } = setup();
    const issued = await issueOk(service, { maxAttempts: 3 });
    const attempt = (code: string) =>
      service.confirm({
        userId: "user-jane",
        purpose: "notification.chat-link",
        challengeId: issued.challengeId,
        code,
      });
    expect(await attempt("000000")).toEqual({
      ok: false,
      reason: "wrong",
      attemptsLeft: 2,
    });
    expect(await attempt("not a code")).toEqual({
      ok: false,
      reason: "wrong",
      attemptsLeft: 1,
    });
    expect(await attempt("000001")).toEqual({ ok: false, reason: "locked" });
    expect(await attempt(issued.code)).toEqual({ ok: false, reason: "locked" });
    expect(store.events.map((e) => e.event)).toEqual([
      "issued",
      "wrong-code",
      "wrong-code",
      "locked",
    ]);
  });

  it("concurrent guesses on two pods never exceed maxAttempts comparisons", async () => {
    const { service, otherPod, store } = setup();
    const issued = await issueOk(service, { maxAttempts: 2 });
    const guesses = Array.from({ length: 6 }, (_, index) =>
      (index % 2 === 0 ? service : otherPod).confirm({
        userId: "user-jane",
        purpose: "notification.chat-link",
        challengeId: issued.challengeId,
        code: String(index).padStart(6, "9"),
      }),
    );
    const results = await Promise.all(guesses);
    expect(results.filter((r) => !r.ok && r.reason === "wrong")).toHaveLength(1);
    expect(store.challenges.get(issued.challengeId)?.attempts).toBe(2);
  });
});

describe("verification service: rate limits (atomic store counters)", () => {
  it("limits one user to 5 codes per hour across pods and purposes", async () => {
    const { service, otherPod, advance } = setup();
    for (let index = 0; index < 5; index++) {
      const pod = index % 2 === 0 ? service : otherPod;
      expect(
        (await pod.issue(input({ subject: `slack:U${index}` }))).ok,
      ).toBe(true);
    }
    const refused = await otherPod.issue(input({ subject: "slack:U99" }));
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.reason).toBe("rate-limited");
      expect(refused.retryAfterMs).toBe(3_600_000);
    }
    advance(3_600_000);
    expect((await service.issue(input({ subject: "slack:U99" }))).ok).toBe(true);
  });

  it("limits one subject to 3 codes per hour, whoever asks", async () => {
    const { service, store } = setup();
    for (const userId of ["a", "b", "c"]) {
      expect((await service.issue(input({ userId }))).ok).toBe(true);
    }
    expect((await service.issue(input({ userId: "d" }))).ok).toBe(false);
    expect(store.events.at(-1)?.event).toBe("rate-limited");
    // A different subject for a fresh user is unaffected.
    expect(
      (await service.issue(input({ userId: "d", subject: "slack:U2" }))).ok,
    ).toBe(true);
  });

  it("a refused issue does not count against the other limit", async () => {
    const { service, store } = setup();
    for (const userId of ["a", "b", "c"]) await service.issue(input({ userId }));
    // User "d" is refused twice by the exhausted SUBJECT limit; neither refusal
    // may spend d's own per-user budget.
    expect((await service.issue(input({ userId: "d" }))).ok).toBe(false);
    expect((await service.issue(input({ userId: "d" }))).ok).toBe(false);
    expect(store.rateWindows.get("issue:user:d")).toBeUndefined();
    for (let index = 0; index < 5; index++) {
      expect(
        (await service.issue(input({ userId: "d", subject: `s${index}` }))).ok,
      ).toBe(true);
    }
    expect((await service.issue(input({ userId: "d", subject: "s9" }))).ok).toBe(
      false,
    );
  });

  it("never lets concurrent issues past a limit", async () => {
    const { service, otherPod, store } = setup();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        (index % 2 === 0 ? service : otherPod).issue(
          input({ subject: `slack:U${index}` }),
        ),
      ),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(5);
    expect(store.rateWindows.get("issue:user:user-jane")?.count).toBe(5);
  });
});

describe("issueQuotaVerdict", () => {
  const now = new Date("2026-12-01T10:30:00Z");
  const windowStart = new Date("2026-12-01T10:00:00Z");
  it("allows while every counter is within its max", () => {
    expect(
      issueQuotaVerdict({
        counted: [{ limit: { key: "a", max: 3 }, count: 3, windowStart }],
        now,
        windowMs: 3_600_000,
      }),
    ).toEqual({ allowed: true });
  });

  it("refuses past a max and waits for the latest exhausted window to end", () => {
    expect(
      issueQuotaVerdict({
        counted: [
          { limit: { key: "a", max: 3 }, count: 4, windowStart },
          {
            limit: { key: "b", max: 5 },
            count: 6,
            windowStart: new Date("2026-12-01T10:20:00Z"),
          },
          { limit: { key: "c", max: 5 }, count: 1, windowStart: now },
        ],
        now,
        windowMs: 3_600_000,
      }),
    ).toEqual({ allowed: false, retryAfterMs: 50 * 60_000 });
  });

  it("asks for at least a second", () => {
    expect(
      issueQuotaVerdict({
        counted: [
          {
            limit: { key: "a", max: 1 },
            count: 2,
            windowStart: new Date(now.getTime() - 3_600_000 + 10),
          },
        ],
        now,
        windowMs: 3_600_000,
      }),
    ).toEqual({ allowed: false, retryAfterMs: 1000 });
  });
});

describe("verification service: inspect and sweep", () => {
  it("shows an open challenge to its user only", async () => {
    const { service } = setup();
    const issued = await issueOk(service, { context: { channel: "Slack" } });
    expect(
      await service.inspect({
        userId: "user-jane",
        purpose: "notification.chat-link",
        challengeId: issued.challengeId,
      }),
    ).toEqual({
      status: "pending",
      subject: "slack:U123",
      context: { channel: "Slack" },
      expiresAt: issued.expiresAt,
      attemptsLeft: 5,
    });
    expect(
      await service.inspect({
        userId: "user-mallory",
        purpose: "notification.chat-link",
        challengeId: issued.challengeId,
      }),
    ).toEqual({ status: "not-yours" });
    expect(
      await service.inspect({
        userId: "user-jane",
        purpose: "other.purpose",
        challengeId: issued.challengeId,
      }),
    ).toBeUndefined();
  });

  it("sweeps expired challenges, audit events past retention and ended rate windows", async () => {
    const { service, store, advance } = setup();
    await issueOk(service);
    advance(VERIFICATION_EVENT_RETENTION_MS + 1);
    await issueOk(service, { subject: "slack:U2" });
    // The first subject's window ended; the user's window restarted with the
    // second issue, which also opened the second subject's window.
    expect(await service.sweep()).toEqual({
      challenges: 1,
      events: 1,
      rateWindows: 1,
    });
    expect(store.challenges.size).toBe(1);
    expect(store.events).toHaveLength(1);
    expect(store.rateWindows.size).toBe(2);
  });
});
