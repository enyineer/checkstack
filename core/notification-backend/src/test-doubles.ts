import { randomUUID } from "node:crypto";
import type {
  ChannelIdentity,
  InteractionStore,
  LinkRequest,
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
} {
  const roots = new Map<string, ThreadRoot>();
  const touched: string[] = [];
  return {
    roots,
    touched,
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
  linkRequests: Map<string, LinkRequest>;
  identities: ChannelIdentity[];
} {
  const actions = new Map<string, StoredAction>();
  const linkRequests = new Map<string, LinkRequest>();
  const identities: ChannelIdentity[] = [];
  const replays = new Set<string>();
  return {
    actions,
    linkRequests,
    identities,
    async createActions({ actionId, params, strategyQualifiedId, recipients, expiresAt }) {
      const handles = new Map<string, string>();
      for (const r of recipients) {
        const id = randomUUID();
        actions.set(id, {
          id,
          actionId,
          params,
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
    async createLinkRequest({ strategyQualifiedId, externalUserId, displayName, expiresAt }) {
      const id = randomUUID();
      linkRequests.set(id, {
        id,
        strategyQualifiedId,
        externalUserId,
        displayName,
        expiresAt,
      });
      return id;
    },
    async getLinkRequest({ id }) {
      return linkRequests.get(id);
    },
    async deleteLinkRequest({ id }) {
      linkRequests.delete(id);
    },
    async pruneExpired() {},
  };
}
