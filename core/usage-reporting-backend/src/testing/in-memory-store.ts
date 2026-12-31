import {
  MAX_COUNTER_KEYS_PER_DAY,
  MAX_ERROR_FINGERPRINTS_PER_DAY,
  selectWithinCap,
} from "../caps";
import { DROPPED_KEY } from "../counter-keys";
import { errorRowKey, type UsageState, type UsageStore } from "../store";

const keysOfDay = ({ map, day }: { map: Map<string, number>; day: string }) =>
  new Set(
    [...map.keys()]
      .filter((key) => key.startsWith(`${day}|`))
      .map((key) => key.slice(day.length + 1)),
  );

/** An in-memory `UsageStore` for tests: same semantics as the Postgres one. */
export function createInMemoryUsageStore(): UsageStore & {
  counters: Map<string, number>;
  errors: Map<string, number>;
  state: () => UsageState | undefined;
} {
  let state: UsageState | undefined;
  const counters = new Map<string, number>(); // `${day}|${key}`
  const errors = new Map<string, number>(); // `${day}|${kind}|${class}|${hash}|${plugin}`

  return {
    counters,
    errors,
    state: () => state,
    async ensureState({ newInstallationId }) {
      state ??= {
        level: undefined,
        decidedAt: undefined,
        acknowledgedSchemaVersion: undefined,
        declinedAtMajor: undefined,
        installationId: newInstallationId,
        lastReportAt: undefined,
        lastReportPayload: undefined,
        lastReportStatus: undefined,
      };
      return state;
    },
    async saveDecision(decision) {
      if (!state) throw new Error("ensureState first");
      state = { ...state, ...decision };
    },
    async saveLastReport({ at, payload, status }) {
      if (!state) throw new Error("ensureState first");
      state = {
        ...state,
        lastReportAt: at,
        lastReportPayload: payload,
        lastReportStatus: status,
      };
    },
    async incrementCounters({ day, rows: requested }) {
      const rows = selectWithinCap({
        rows: requested,
        keyOf: (row) => row.key,
        existingKeys: keysOfDay({ map: counters, day }),
        cap: MAX_COUNTER_KEYS_PER_DAY,
        exemptKeys: new Set([DROPPED_KEY]),
      });
      for (const row of rows) {
        const key = `${day}|${row.key}`;
        counters.set(key, (counters.get(key) ?? 0) + row.count);
      }
      return { dropped: requested.length - rows.length };
    },
    async incrementErrors({ day, rows: requested }) {
      const rows = selectWithinCap({
        rows: requested,
        keyOf: errorRowKey,
        existingKeys: keysOfDay({ map: errors, day }),
        cap: MAX_ERROR_FINGERPRINTS_PER_DAY,
      });
      for (const row of rows) {
        const key = [day, row.kind, row.errorClass, row.locationHash, row.pluginId].join("|");
        errors.set(key, (errors.get(key) ?? 0) + row.count);
      }
      return { dropped: requested.length - rows.length };
    },
    async readCounters({ day }) {
      return [...counters.entries()].flatMap(([key, count]) =>
        key.startsWith(`${day}|`)
          ? [{ key: key.slice(day.length + 1), count }]
          : [],
      );
    },
    async readErrors({ day }) {
      return [...errors.entries()].flatMap(([key, count]) => {
        const [rowDay, kind, errorClass, locationHash, pluginId] = key.split("|");
        if (rowDay !== day) return [];
        if ((kind !== "backend" && kind !== "frontend") || !errorClass || !locationHash || !pluginId) {
          return [];
        }
        return [{ kind, errorClass, locationHash, pluginId, count }];
      });
    },
    async deleteUpTo({ day }) {
      for (const map of [counters, errors]) {
        for (const key of map.keys()) {
          if ((key.split("|")[0] ?? "") <= day) map.delete(key);
        }
      }
    },
    async pruneBefore({ day }) {
      let removed = 0;
      for (const map of [counters, errors]) {
        for (const key of map.keys()) {
          if ((key.split("|")[0] ?? "") < day) {
            map.delete(key);
            removed += 1;
          }
        }
      }
      return removed;
    },
  };
}
