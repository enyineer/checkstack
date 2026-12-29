import type { NavItemKind, NavPreferences } from "@checkstack/navigation-common";
import { planReorder, planStar, selectRecentToPrune } from "../plan";
import type { NavItemRow, NavigationStore } from "../store";

/**
 * TEST-ONLY {@link NavigationStore} over plain arrays. It applies the same
 * pure planners as the Postgres store, so router tests exercise the real
 * rules (cap, idempotent star, reorder ownership, recent pruning) and the
 * per-user scoping without a database. Never use it in production: state
 * here is process-local (see `.claude/rules/state-and-scale.md`).
 */
export function createInMemoryNavigationStore({
  now = () => new Date(),
}: { now?: () => Date } = {}) {
  const items: Array<NavItemRow & { userId: string }> = [];
  const preferences = new Map<string, NavPreferences>();

  const own = ({ userId, kind }: { userId: string; kind: NavItemKind }) =>
    items.filter((row) => row.userId === userId && row.kind === kind);

  const remove = (predicate: (row: NavItemRow & { userId: string }) => boolean) => {
    for (let i = items.length - 1; i >= 0; i--) {
      if (predicate(items[i])) items.splice(i, 1);
    }
  };

  const store: NavigationStore = {
    async listItems({ userId, kind }) {
      return own({ userId, kind }).map(({ userId: _u, ...row }) => ({ ...row }));
    },

    async star({ userId, key, target, label, limit }) {
      const existing = own({ userId, kind: "star" });
      const plan = planStar({ existing, key, limit });
      if (plan.action === "reject") return { ok: false, reason: "limit" };
      const current = existing.find((row) => row.key === key);
      if (current) {
        current.target = target;
        current.label = label;
        const { userId: _u, ...row } = current;
        return { ok: true, row: { ...row } };
      }
      const position = plan.action === "insert" ? plan.position : 0;
      const at = now();
      const row = {
        userId,
        kind: "star",
        key,
        target,
        label,
        position,
        visitedAt: at,
        createdAt: at,
      };
      items.push(row);
      const { userId: _u, ...out } = row;
      return { ok: true, row: { ...out } };
    },

    async unstar({ userId, key }) {
      remove(
        (row) => row.userId === userId && row.kind === "star" && row.key === key,
      );
    },

    async reorderStarred({ userId, keys }) {
      const owned = own({ userId, kind: "star" });
      for (const change of planReorder({ owned, keys })) {
        const row = owned.find((r) => r.key === change.key);
        if (row) row.position = change.position;
      }
    },

    async recordVisit({ userId, key, target, label, limit }) {
      const at = now();
      const current = own({ userId, kind: "recent" }).find((r) => r.key === key);
      if (current) {
        current.target = target;
        current.label = label;
        current.visitedAt = at;
      } else {
        items.push({
          userId,
          kind: "recent",
          key,
          target,
          label,
          position: 0,
          visitedAt: at,
          createdAt: at,
        });
      }
      const prune = new Set(
        selectRecentToPrune({ rows: own({ userId, kind: "recent" }), limit }),
      );
      remove(
        (row) =>
          row.userId === userId && row.kind === "recent" && prune.has(row.key),
      );
    },

    async getPreferences({ userId }) {
      const stored = preferences.get(userId);
      return stored ? { ...stored } : undefined;
    },

    async setPreferences({ userId, update }) {
      const next: NavPreferences = {
        defaultEnvironmentId: preferences.get(userId)?.defaultEnvironmentId ?? null,
      };
      if (update.defaultEnvironmentId !== undefined) {
        next.defaultEnvironmentId = update.defaultEnvironmentId;
      }
      preferences.set(userId, next);
      return { ...next };
    },

    async deleteUser({ userId }) {
      remove((row) => row.userId === userId);
      preferences.delete(userId);
    },

    async forgetEnvironments({ ids }) {
      for (const stored of preferences.values()) {
        if (stored.defaultEnvironmentId !== null && ids.includes(stored.defaultEnvironmentId)) {
          stored.defaultEnvironmentId = null;
        }
      }
    },
  };

  return {
    store,
    /** Raw rows, for assertions (and to plant malformed targets). */
    rows: items,
    preferences,
  };
}
