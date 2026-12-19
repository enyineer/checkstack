import {
  DEFAULT_FINDABILITY_SETTINGS,
  type FindabilitySettings,
} from "@checkstack/navigation-common";
import type { FindabilityRow } from "../findability/logic";
import type { FindabilitySettingsStore } from "../findability/service";
import type { FindabilityStore } from "../findability/store";

/** In-memory findability counters with the same semantics as the DB store. */
export function createInMemoryFindabilityStore(): {
  store: FindabilityStore;
  days: Map<string, Map<string, FindabilityRow>>;
} {
  const days = new Map<string, Map<string, FindabilityRow>>();
  const keyOf = (row: FindabilityRow) =>
    JSON.stringify([row.metric, row.routeId, row.bucket]);
  const store: FindabilityStore = {
    async increment({ day, rows }) {
      const bucket = days.get(day) ?? new Map<string, FindabilityRow>();
      for (const row of rows) {
        const existing = bucket.get(keyOf(row));
        if (existing) {
          existing.count += row.count;
          existing.totalMs += row.totalMs;
        } else {
          bucket.set(keyOf(row), { ...row });
        }
      }
      days.set(day, bucket);
    },
    async sumSince({ sinceDay }) {
      const sums = new Map<string, FindabilityRow>();
      for (const [day, rows] of days) {
        if (day < sinceDay) continue;
        for (const row of rows.values()) {
          const existing = sums.get(keyOf(row));
          if (existing) {
            existing.count += row.count;
            existing.totalMs += row.totalMs;
          } else {
            sums.set(keyOf(row), { ...row });
          }
        }
      }
      return [...sums.values()];
    },
    async pruneBefore({ beforeDay }) {
      let deleted = 0;
      for (const [day, rows] of days) {
        if (day < beforeDay) {
          deleted += rows.size;
          days.delete(day);
        }
      }
      return deleted;
    },
    async clear() {
      let deleted = 0;
      for (const rows of days.values()) deleted += rows.size;
      days.clear();
      return deleted;
    },
  };
  return { store, days };
}

/** In-memory settings starting from the defaults (collection off). */
export function createInMemoryFindabilitySettings(
  initial: FindabilitySettings = DEFAULT_FINDABILITY_SETTINGS,
): FindabilitySettingsStore {
  let current = initial;
  return {
    get: async () => current,
    set: async (settings) => {
      current = settings;
    },
  };
}
