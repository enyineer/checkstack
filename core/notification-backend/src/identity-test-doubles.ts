import type * as schema from "./schema";
import type { IdentityRow, IdentityStore } from "./identity-store";
import {
  IdentitySettingsSchema,
  type IdentitySettings,
  type IdentitySettingsStore,
} from "./identity-settings";

type SignInRow = typeof schema.notificationIdentitySignIns.$inferSelect;

/**
 * In-memory stand-in for {@link IdentityStore}: one row per (user, channel),
 * sign-ins consumed once. Same contract as the Postgres store.
 */
export function createMemoryIdentityStore(): IdentityStore & {
  rows: IdentityRow[];
  signIns: SignInRow[];
} {
  const rows: IdentityRow[] = [];
  const signIns: SignInRow[] = [];
  const find = (userId: string, strategyId: string) =>
    rows.findIndex((r) => r.userId === userId && r.strategyQualifiedId === strategyId);
  const holds = (row: IdentityRow) =>
    row.status === "active" &&
    rows.some(
      (r) =>
        r.userId !== row.userId &&
        r.status === "active" &&
        r.strategyQualifiedId === row.strategyQualifiedId &&
        r.addressKey === row.addressKey,
    );
  const moved = (index: number, since: Date | undefined) =>
    since !== undefined && rows[index].updatedAt.getTime() !== since.getTime();
  const store: IdentityStore = {
    async get({ userId, strategyId }) {
      const index = find(userId, strategyId);
      return index === -1 ? undefined : { ...rows[index] };
    },
    async listForUser({ userId }) {
      return rows.filter((r) => r.userId === userId).map((r) => ({ ...r }));
    },
    async listForStrategy({ strategyId }) {
      return rows.filter((r) => r.strategyQualifiedId === strategyId).map((r) => ({ ...r }));
    },
    async listActive({ strategyId, userIds }) {
      return rows
        .filter(
          (r) =>
            r.strategyQualifiedId === strategyId &&
            r.status === "active" &&
            userIds.includes(r.userId),
        )
        .map((r) => ({ ...r }));
    },
    async activeHolders({ strategyId, addressKey, exceptUserId }) {
      return rows
        .filter(
          (r) =>
            r.strategyQualifiedId === strategyId &&
            r.addressKey === addressKey &&
            r.status === "active" &&
            r.userId !== exceptUserId,
        )
        .map((r) => r.userId);
    },
    async upsert({ row, now, unchangedSince }) {
      const index = find(row.userId, row.strategyQualifiedId);
      if (index !== -1 && moved(index, unchangedSince)) return false;
      const next: IdentityRow = {
        ...row,
        checkedAt: row.checkedAt ?? null,
        createdAt: index === -1 ? now : rows[index].createdAt,
        updatedAt: now,
      };
      if (holds(next)) return false;
      if (index === -1) rows.push(next);
      else rows[index] = next;
      return true;
    },
    async insertIfAbsent({ row, now }) {
      if (find(row.userId, row.strategyQualifiedId) !== -1) return false;
      const next = { ...row, checkedAt: null, createdAt: now, updatedAt: now };
      if (holds(next)) return false;
      rows.push(next);
      return true;
    },
    async patch({ userId, strategyId, set, now, unchangedSince }) {
      const index = find(userId, strategyId);
      if (index === -1 || moved(index, unchangedSince)) return false;
      const next = { ...rows[index], ...set, updatedAt: now };
      if (holds(next)) return false;
      rows[index] = next;
      return true;
    },
    async remove({ userId, strategyId, unchangedSince }) {
      const index = find(userId, strategyId);
      if (index !== -1 && !moved(index, unchangedSince)) rows.splice(index, 1);
    },
    async removeSuggestions({ strategyId }) {
      let removed = 0;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i].strategyQualifiedId === strategyId && rows[i].status === "suggested") {
          rows.splice(i, 1);
          removed += 1;
        }
      }
      return removed;
    },
    async removeAllOfUser({ userId }) {
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i].userId === userId) rows.splice(i, 1);
      }
      for (let i = signIns.length - 1; i >= 0; i -= 1) {
        if (signIns[i].userId === userId) signIns.splice(i, 1);
      }
    },
    async countByStatus({ strategyId }) {
      const counts = { active: 0, suggested: 0, paused: 0, declined: 0 };
      for (const r of rows) if (r.strategyQualifiedId === strategyId) counts[r.status] += 1;
      return counts;
    },
    async createSignIn({ signIn }) {
      signIns.push({ ...signIn });
    },
    async consumeSignIn({ id, now }) {
      const index = signIns.findIndex((s) => s.id === id && s.expiresAt > now);
      if (index === -1) return;
      const [row] = signIns.splice(index, 1);
      return row;
    },
    async pruneSignIns({ now }) {
      for (let i = signIns.length - 1; i >= 0; i -= 1) {
        if (signIns[i].expiresAt < now) signIns.splice(i, 1);
      }
    },
  };
  return Object.assign(store, { rows, signIns });
}

/** In-memory {@link IdentitySettingsStore}. */
export function createMemoryIdentitySettingsStore(): IdentitySettingsStore & {
  values: Map<string, IdentitySettings>;
} {
  const values = new Map<string, IdentitySettings>();
  return {
    values,
    async get(strategyId) {
      return values.get(strategyId) ?? IdentitySettingsSchema.parse({});
    },
    async update(strategyId, change) {
      const next = IdentitySettingsSchema.parse(
        change(values.get(strategyId) ?? IdentitySettingsSchema.parse({})),
      );
      values.set(strategyId, next);
      return next;
    },
    async exists(strategyId) {
      return values.has(strategyId);
    },
  };
}
