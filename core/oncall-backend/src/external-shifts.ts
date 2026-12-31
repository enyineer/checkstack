import type { CachedScope } from "@checkstack/cache-utils";
import type {
  ExternalUserMatch,
  ExternalUserRef,
  ProviderShift,
} from "@checkstack/oncall-backend-api";
import type { Schedule } from "@checkstack/oncall-common";
import type { ExternalShiftsReader } from "./on-call";

/** External shifts are fresh for a minute: a handoff is never later than that. */
export const EXTERNAL_SHIFTS_TTL_MS = 60_000;
/** Windows are widened to this grid so nearby reads share one cache entry. */
export const EXTERNAL_WINDOW_BUCKET_MS = 5 * 60_000;

interface StoredShift {
  externalId: string;
  name: string | null;
  email: string | null;
  checkstackUserId: string | null;
  start: number;
  end: number;
}

/**
 * Pure: the cache key of an external schedule's shifts in a window widened to
 * the bucket grid. The schedule's `updatedAt` is part of the key, so editing
 * its provider reference or external id can never serve the old answer.
 */
export function externalShiftsKey({
  scheduleId,
  updatedAt,
  from,
  to,
}: {
  scheduleId: string;
  updatedAt: Date;
  from: Date;
  to: Date;
}): { key: string; from: Date; to: Date } {
  const bucket = EXTERNAL_WINDOW_BUCKET_MS;
  const start = Math.floor(from.getTime() / bucket) * bucket;
  const end = Math.ceil(to.getTime() / bucket) * bucket;
  return {
    key: `shifts:${scheduleId}:${updatedAt.getTime()}:${start}:${end}`,
    from: new Date(start),
    to: new Date(end),
  };
}

/** Resolves external people to Checkstack users (manual mapping, verified email). */
export type ExternalUserMapper = (args: {
  schedule: Schedule;
  refs: ExternalUserRef[];
}) => Promise<Map<string, ExternalUserMatch>>;

/**
 * The provider's own answer for a (widened) window, on the SHARED platform
 * cache (never pod-local): every pod sees the same value and the provider is
 * asked once per bucket and minute. Values are stored as plain JSON. People are
 * NOT mapped here: a mapping change takes effect on the next read, not after
 * the cache entry expires.
 */
export async function readExternalShifts({
  cache,
  schedule,
  from,
  to,
  load,
}: {
  cache: CachedScope;
  schedule: Schedule;
  from: Date;
  to: Date;
  load: (window: { from: Date; to: Date }) => Promise<ProviderShift[]>;
}): Promise<ProviderShift[]> {
  const window = externalShiftsKey({
    scheduleId: schedule.id,
    updatedAt: schedule.updatedAt,
    from,
    to,
  });
  const stored = await cache.wrap<StoredShift[]>({
    key: window.key,
    loader: async () => {
      const loaded = await load({ from: window.from, to: window.to });
      return loaded.map((s) => ({
        externalId: s.userRef.externalId,
        name: s.userRef.name,
        email: s.userRef.email,
        checkstackUserId: s.userRef.checkstackUserId,
        start: s.start.getTime(),
        end: s.end.getTime(),
      }));
    },
    ttlMs: EXTERNAL_SHIFTS_TTL_MS,
  });
  return stored.map((s): ProviderShift => ({
    userRef: {
      externalId: s.externalId,
      name: s.name,
      email: s.email,
      checkstackUserId: s.checkstackUserId,
    },
    start: new Date(s.start),
    end: new Date(s.end),
  }));
}

/** The distinct people of some shifts. */
export function peopleOfShifts({
  shifts,
}: {
  shifts: ReadonlyArray<ProviderShift>;
}): ExternalUserRef[] {
  return [
    ...new Map(shifts.map((s) => [s.userRef.externalId, s.userRef])).values(),
  ];
}

/**
 * Reads an external schedule's shifts (shared cache) and ties each person to a
 * Checkstack user through `mapUsers`, so resolution sees real users: a mapped
 * person is paged as that user, an unmapped one stays a name.
 */
export function createExternalShiftsReader({
  cache,
  mapUsers,
}: {
  cache: CachedScope;
  mapUsers?: ExternalUserMapper;
}): ExternalShiftsReader {
  return async ({ schedule, from, to, load }) => {
    const shifts = await readExternalShifts({
      cache,
      schedule,
      from,
      to,
      load,
    });
    if (!mapUsers) return shifts;
    const matches = await mapUsers({
      schedule,
      refs: peopleOfShifts({ shifts }),
    });
    if (matches.size === 0) return shifts;
    return shifts.map((shift) => {
      const match = matches.get(shift.userRef.externalId);
      return match
        ? {
            ...shift,
            userRef: { ...shift.userRef, checkstackUserId: match.userId },
          }
        : shift;
    });
  };
}
