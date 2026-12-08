import type { ConfigService } from "@checkstack/backend-api";
import {
  DEFAULT_FINDABILITY_SETTINGS,
  FindabilitySettingsSchema,
  type FindabilityCounter,
  type FindabilityReport,
  type FindabilitySettings,
  type FindabilityStatus,
} from "@checkstack/navigation-common";
import {
  buildFindabilityReport,
  sanitizeCounters,
  utcDay,
  windowStartDay,
} from "./logic";
import type { FindabilityStore } from "./store";

/** Where the admin settings live (the platform's shared, DB-backed config). */
export interface FindabilitySettingsStore {
  get(): Promise<FindabilitySettings>;
  set(settings: FindabilitySettings): Promise<void>;
}

const CONFIG_ID = "findability-settings";
const CONFIG_VERSION = 1;

/** Settings stored through the plugin-scoped `ConfigService` (Postgres). */
export function createConfigFindabilitySettingsStore({
  config,
}: {
  config: Pick<ConfigService, "get" | "set">;
}): FindabilitySettingsStore {
  return {
    async get() {
      const stored = await config.get(
        CONFIG_ID,
        FindabilitySettingsSchema,
        CONFIG_VERSION,
      );
      return stored ?? DEFAULT_FINDABILITY_SETTINGS;
    },
    async set(settings) {
      await config.set(
        CONFIG_ID,
        FindabilitySettingsSchema,
        CONFIG_VERSION,
        settings,
      );
    },
  };
}

export interface FindabilityService {
  getStatus(): Promise<FindabilityStatus>;
  /** Store a client batch; a no-op (accepted: false) while collection is off. */
  record(props: { counters: FindabilityCounter[] }): Promise<{ accepted: boolean }>;
  getSettings(): Promise<FindabilitySettings>;
  setSettings(props: {
    update: Partial<FindabilitySettings>;
  }): Promise<FindabilitySettings>;
  getReport(props: { days: number }): Promise<FindabilityReport>;
  clear(): Promise<{ deletedRows: number }>;
  /** Delete days outside the retention window (hourly sweep). */
  sweep(): Promise<number>;
}

/**
 * Findability telemetry. All state is in Postgres (the counters table and the
 * shared config row), so every pod answers the same.
 */
export function createFindabilityService({
  store,
  settings,
  now = () => new Date(),
}: {
  store: FindabilityStore;
  settings: FindabilitySettingsStore;
  now?: () => Date;
}): FindabilityService {
  const prune = async (current: FindabilitySettings): Promise<number> => {
    // Keep exactly `retentionDays` days, today included.
    const beforeDay = windowStartDay({
      now: now(),
      days: current.retentionDays,
    });
    return store.pruneBefore({ beforeDay });
  };

  return {
    async getStatus() {
      const current = await settings.get();
      return {
        enabled: current.enabled,
        recordSearchTerms: current.recordSearchTerms,
      };
    },

    async record({ counters }) {
      const current = await settings.get();
      if (!current.enabled) return { accepted: false };
      const rows = sanitizeCounters({
        counters,
        recordSearchTerms: current.recordSearchTerms,
      });
      await store.increment({ day: utcDay({ now: now() }), rows });
      return { accepted: true };
    },

    getSettings: () => settings.get(),

    async setSettings({ update }) {
      const next = FindabilitySettingsSchema.parse({
        ...(await settings.get()),
        ...stripUndefined(update),
      });
      await settings.set(next);
      // A shorter retention takes effect now, not at the next sweep.
      await prune(next);
      return next;
    },

    async getReport({ days }) {
      const current = await settings.get();
      const since = windowStartDay({
        now: now(),
        days: Math.min(days, current.retentionDays),
      });
      const rows = await store.sumSince({ sinceDay: since });
      return buildFindabilityReport({ rows, enabled: current.enabled, since });
    },

    async clear() {
      return { deletedRows: await store.clear() };
    },

    async sweep() {
      return prune(await settings.get());
    },
  };
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}
