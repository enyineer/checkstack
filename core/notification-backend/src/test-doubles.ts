import {
  FAN_OUT_LEASE_MS,
  type ClaimedFanOut,
  type FanOutStore,
} from "./fan-out-store";
import { randomUUID } from "node:crypto";
import {
  normalizeVerificationCode,
  type VerificationIssueInput,
  type VerificationService,
} from "@checkstack/backend-api";
import type {
  ChannelIdentity,
  InteractionStore,
  StoredAction,
} from "./interaction-stores";
import type {
  DigestStore,
  HeldItem,
  NewHeldItem,
  ThreadRoot,
  ThreadStore,
} from "./delivery-stores";

/**
 * In-memory stores with the SAME contract as the Postgres ones, shared by
 * several pods in a test. `claimDue` hands each row to exactly one caller,
 * like `FOR UPDATE SKIP LOCKED` + a claim token do in SQL.
 */
export function createMemoryDigestStore(): DigestStore & {
  rows: Array<HeldItem & { claimedAt: Date | null; claimToken: string | null; deliveredAt: Date | null }>;
} {
  const rows: Array<
    HeldItem & {
      claimedAt: Date | null;
      claimToken: string | null;
      deliveredAt: Date | null;
    }
  > = [];
  return {
    rows,
    async insert({ item }: { item: NewHeldItem }) {
      rows.push({
        ...item,
        id: randomUUID(),
        createdAt: new Date(),
        attempts: 0,
        claimedAt: null,
        claimToken: null,
        deliveredAt: null,
      });
    },
    async claimDue({ now, claimToken, limit, leaseMs }) {
      const stale = now.getTime() - leaseMs;
      const due = rows
        .filter(
          (r) =>
            r.deliveredAt === null &&
            r.releaseAt.getTime() <= now.getTime() &&
            (r.claimedAt === null || r.claimedAt.getTime() < stale),
        )
        .slice(0, limit);
      for (const row of due) {
        row.claimedAt = now;
        row.claimToken = claimToken;
      }
      return due.map((r) => ({ ...r }));
    },
    async renew({ ids, claimToken, now }) {
      const kept = rows.filter(
        (r) => ids.includes(r.id) && r.claimToken === claimToken && r.deliveredAt === null,
      );
      for (const row of kept) row.claimedAt = now;
      return new Set(kept.map((r) => r.id));
    },
    async finish({ ids, claimToken, now }) {
      let n = 0;
      for (const row of rows) {
        if (
          ids.includes(row.id) &&
          row.claimToken === claimToken &&
          row.deliveredAt === null
        ) {
          row.deliveredAt = now;
          n += 1;
        }
      }
      return n;
    },
    async pruneFinished({ before }) {
      const keep = rows.filter(
        (r) => !(r.deliveredAt && r.deliveredAt.getTime() < before.getTime()),
      );
      const removed = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return removed;
    },
    async releaseForRetry({ ids, claimToken, retryAt }) {
      for (const row of rows) {
        if (ids.includes(row.id) && row.claimToken === claimToken) {
          row.claimedAt = null;
          row.claimToken = null;
          row.releaseAt = retryAt;
          row.attempts += 1;
        }
      }
    },
    async releaseNow({ userId, strategyQualifiedId, now }) {
      for (const row of rows) {
        if (
          row.userId === userId &&
          row.deliveredAt === null &&
          (!strategyQualifiedId || row.strategyQualifiedId === strategyQualifiedId)
        ) {
          row.releaseAt = now;
        }
      }
    },
    async countPending({ userId }) {
      const counts = new Map<string, number>();
      for (const row of rows) {
        if (row.userId === userId && row.deliveredAt === null) {
          counts.set(
            row.strategyQualifiedId,
            (counts.get(row.strategyQualifiedId) ?? 0) + 1,
          );
        }
      }
      return [...counts].map(([strategyQualifiedId, count]) => ({
        strategyQualifiedId,
        count,
      }));
    },
  };
}

function key(a: {
  threadKey: string;
  strategyQualifiedId: string;
  userId: string;
}): string {
  return `${a.threadKey}|${a.strategyQualifiedId}|${a.userId}`;
}

export function createMemoryThreadStore(): ThreadStore & {
  roots: Map<string, ThreadRoot>;
  touched: string[];
  /** Threads (`<threadKey>|<userId>`) with a message newer than any asked for. */
  newer: Set<string>;
} {
  const newer = new Set<string>();
  const roots = new Map<string, ThreadRoot>();
  const touched: string[] = [];
  return {
    roots,
    touched,
    newer,
    async hasNewerMessage({ threadKey, userId }) {
      return newer.has(`${threadKey}|${userId}`);
    },
    async loadRoots({ threadKey, userIds }) {
      const result = new Map<string, Map<string, ThreadRoot>>();
      for (const [k, root] of roots) {
        const [tk, strategy, userId] = k.split("|") as [string, string, string];
        if (tk !== threadKey || !userIds.includes(userId)) continue;
        const byStrategy = result.get(userId) ?? new Map();
        byStrategy.set(strategy, root);
        result.set(userId, byStrategy);
      }
      return result;
    },
    async saveRoot(args) {
      roots.set(key(args), args.root);
    },
    async touch(args) {
      touched.push(key(args));
    },
    async prune() {
      return 0;
    },
  };
}

export function createMemoryInteractionStore(): InteractionStore & {
  actions: Map<string, StoredAction>;
  identities: ChannelIdentity[];
  claims: Map<string, { userId: string; expiresAt: Date }>;
} {
  const actions = new Map<string, StoredAction>();
  const identities: ChannelIdentity[] = [];
  const replays = new Set<string>();
  const claims = new Map<string, { userId: string; expiresAt: Date }>();
  return {
    actions,
    identities,
    claims,
    async claimChatLink({ strategyQualifiedId, externalUserId, userId, expiresAt }) {
      claims.set(`${strategyQualifiedId}:${externalUserId}`, { userId, expiresAt });
    },
    async takeChatLinkClaim({ strategyQualifiedId, externalUserId, now }) {
      const key = `${strategyQualifiedId}:${externalUserId}`;
      const claim = claims.get(key);
      claims.delete(key);
      return claim && claim.expiresAt > now ? claim.userId : undefined;
    },
    async createActions({ actionId, params, paramsVersion, strategyQualifiedId, recipients, expiresAt }) {
      const handles = new Map<string, string>();
      for (const r of recipients) {
        const id = randomUUID();
        actions.set(id, {
          id,
          actionId,
          params,
          paramsVersion,
          strategyQualifiedId,
          recipientUserId: r.userId,
          expiresAt,
        });
        handles.set(r.userId, id);
      }
      return handles;
    },
    async getAction({ id }) {
      return actions.get(id);
    },
    async recordReplay({ replayKey }) {
      if (replays.has(replayKey)) return false;
      replays.add(replayKey);
      return true;
    },
    async findIdentity({ strategyQualifiedId, externalUserId }) {
      return identities.find(
        (i) =>
          i.strategyQualifiedId === strategyQualifiedId &&
          i.externalUserId === externalUserId,
      );
    },
    async listIdentities({ userId }) {
      return identities.filter((i) => i.userId === userId);
    },
    async linkIdentity({ strategyQualifiedId, externalUserId, userId, displayName }) {
      const existing = identities.find(
        (i) =>
          i.strategyQualifiedId === strategyQualifiedId &&
          i.externalUserId === externalUserId,
      );
      if (existing && existing.userId !== userId) {
        return { ok: false, reason: "linked-to-other-user" };
      }
      if (!existing) {
        identities.push({
          strategyQualifiedId,
          externalUserId,
          userId,
          displayName,
          linkedAt: new Date(),
        });
      }
      return { ok: true };
    },
    async unlinkIdentity({ userId, strategyQualifiedId, externalUserId }) {
      const index = identities.findIndex(
        (i) =>
          i.userId === userId &&
          i.strategyQualifiedId === strategyQualifiedId &&
          i.externalUserId === externalUserId,
      );
      if (index !== -1) identities.splice(index, 1);
    },
    async deleteIdentitiesOfUser({ userId }) {
      for (let i = identities.length - 1; i >= 0; i--) {
        if (identities[i]?.userId === userId) identities.splice(i, 1);
      }
    },
    async pruneExpired() {},
  };
}

interface FakeChallenge {
  input: VerificationIssueInput;
  code: string;
  attempts: number;
  expiresAt: Date;
}

/**
 * In-memory stand-in for `coreServices.verification` with its contract:
 * user- and purpose-bound, single use, attempt-limited, re-issue replaces.
 * The real service (hashing, shared rate limits, audit) is tested in
 * core/backend. `issued` exposes the plain codes a delivery would carry.
 */
export function createFakeVerificationService({
  now = () => new Date(),
  rateLimited = false,
  issueLimitPerUser,
}: {
  now?: () => Date;
  rateLimited?: boolean;
  /** Like the real per-user issue budget: refuse after this many per userId. */
  issueLimitPerUser?: number;
} = {}): VerificationService & {
  challenges: Map<string, FakeChallenge>;
  issued: Array<{ challengeId: string; code: string; input: VerificationIssueInput }>;
} {
  const challenges = new Map<string, FakeChallenge>();
  const issued: Array<{ challengeId: string; code: string; input: VerificationIssueInput }> = [];
  let counter = 0;
  return {
    challenges,
    issued,
    async issue(input) {
      if (rateLimited) {
        return { ok: false, reason: "rate-limited", retryAfterMs: 120_000 };
      }
      if (
        issueLimitPerUser !== undefined &&
        issued.filter((i) => i.input.userId === input.userId).length >= issueLimitPerUser
      ) {
        return { ok: false, reason: "rate-limited", retryAfterMs: 120_000 };
      }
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

type MemoryFanOut = ClaimedFanOut & { token: string | null; nextAttemptAt: Date };

/** The outbox with the same claim rules as the Postgres store. */
export function createMemoryFanOutStore({
  settled = async () => new Set<string>(),
}: {
  settled?: (args: { notificationId: string }) => Promise<Set<string>>;
} = {}): FanOutStore & {
  rows: Map<string, MemoryFanOut>;
  notifications: Array<{ id: string; userId: string; key: string | null; importance: string }>;
} {
  const rows = new Map<string, MemoryFanOut>();
  const notifications: Array<{
    id: string;
    userId: string;
    key: string | null;
    importance: string;
  }> = [];
  const leaseEnd = (now: Date) => new Date(now.getTime() + FAN_OUT_LEASE_MS);
  let next = 1;
  const claim = (row: MemoryFanOut, { token, now }: { token: string; now: Date }) => {
    row.token = token;
    row.nextAttemptAt = leaseEnd(now);
    row.attempts += 1;
  };
  return {
    rows,
    notifications,
    async insertNotifications({ notifications: values, payload, claim: { token, now } }) {
      return values.flatMap((value) => {
        const key = value.idempotencyKey ?? null;
        if (key && notifications.some((n) => n.userId === value.userId && n.key === key)) {
          return [];
        }
        const notificationId = `n-${notifications.length + 1}`;
        notifications.push({
          id: notificationId,
          userId: value.userId,
          key,
          importance: value.importance ?? "info",
        });
        const row = {
          id: `f-${next++}`,
          notificationId,
          userId: value.userId,
          attempts: 1,
          createdAt: now,
        };
        rows.set(row.id, {
          ...row,
          kind: "user",
          payload,
          token,
          nextAttemptAt: leaseEnd(now),
        });
        return [row];
      });
    },
    async insertTeam({ payload, claim: { token, now } }) {
      const id = `f-${next++}`;
      rows.set(id, {
        id,
        kind: "team",
        payload,
        attempts: 1,
        createdAt: now,
        token,
        nextAttemptAt: leaseEnd(now),
      });
      return { id };
    },
    async existing({ idempotencyKey, userIds }) {
      return notifications
        .filter((n) => n.key === idempotencyKey && userIds.includes(n.userId))
        .map((n) => ({
          notificationId: n.id,
          userId: n.userId,
          outstanding: [...rows.values()].some(
            (row) => row.kind === "user" && row.notificationId === n.id,
          ),
        }));
    },
    async claimFor({ notificationIds, claim: by }) {
      return [...rows.values()].flatMap((row) => {
        if (row.kind !== "user" || !notificationIds.includes(row.notificationId)) return [];
        if (row.nextAttemptAt > by.now) return [];
        claim(row, by);
        return [{ ...row }];
      });
    },
    async claimDue({ claim: by, limit }) {
      const due = [...rows.values()]
        .filter((row) => row.nextAttemptAt <= by.now)
        .slice(0, limit);
      for (const row of due) claim(row, by);
      return due.map((row) => ({ ...row }));
    },
    async renew({ id, claim: { token, now } }) {
      const row = rows.get(id);
      if (row?.token !== token) return false;
      row.nextAttemptAt = leaseEnd(now);
      return true;
    },
    async finish({ ids, token }) {
      for (const id of ids) if (rows.get(id)?.token === token) rows.delete(id);
    },
    async release({ ids, token, retryAt }) {
      for (const id of ids) {
        const row = rows.get(id);
        if (row?.token !== token) continue;
        row.token = null;
        row.nextAttemptAt = retryAt;
      }
    },
    settledChannels: settled,
  };
}
