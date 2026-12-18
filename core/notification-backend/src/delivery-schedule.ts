/**
 * Pure scheduling logic for quiet hours and digests. No I/O, no clock: every
 * function takes `now` so the behaviour is deterministic and testable, and the
 * same decision comes out on every pod.
 *
 * Time zones are IANA names resolved with `Intl` (no dependency). Quiet windows
 * are local wall-clock times, so they follow DST changes.
 */

export type DeliveryMode = "instant" | "hourly" | "daily";
export type Importance = "info" | "warning" | "critical";

/** Why an item is held; also tells the digest which reason line to show. */
export type HeldBy = "quiet-hours" | "hourly" | "daily";

export interface QuietHoursSettings {
  timeZone: string;
  quietHoursEnabled: boolean;
  /** `HH:MM`, inclusive. */
  quietStart: string;
  /** `HH:MM`, exclusive. Earlier than `quietStart` means the window spans midnight. */
  quietEnd: string;
  criticalBypass: boolean;
}

export interface ChannelDeliveryPrefs {
  mode: DeliveryMode;
  /** `HH:MM` local time of the daily digest. */
  dailyAt: string;
  respectQuietHours: boolean;
}

export const DEFAULT_QUIET_HOURS: QuietHoursSettings = {
  timeZone: "UTC",
  quietHoursEnabled: false,
  quietStart: "22:00",
  quietEnd: "07:00",
  criticalBypass: true,
};

export const DEFAULT_CHANNEL_PREFS: ChannelDeliveryPrefs = {
  mode: "instant",
  dailyAt: "09:00",
  respectQuietHours: true,
};

const HM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes since local midnight for an `HH:MM` string. Throws on invalid input. */
export function hmToMinutes({ value }: { value: string }): number {
  const match = HM_PATTERN.exec(value);
  if (!match) throw new Error(`Invalid time of day: ${value}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Whether `timeZone` is an IANA zone this runtime knows. */
export function isValidTimeZone({ timeZone }: { timeZone: string }): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor({ timeZone }: { timeZone: string }): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** The wall-clock time `at` has in `timeZone`. */
export function zonedParts({
  at,
  timeZone,
}: {
  at: Date;
  timeZone: string;
}): ZonedParts {
  const parts = formatterFor({ timeZone }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour") % 24,
    minute: read("minute"),
  };
}

/** Offset (ms) of `timeZone` from UTC at the instant `at`. */
function offsetMs({ at, timeZone }: { at: Date; timeZone: string }): number {
  const p = zonedParts({ at, timeZone });
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  // Compare at minute precision: `at` carries seconds that `zonedParts` drops.
  return asUtc - Math.floor(at.getTime() / 60_000) * 60_000;
}

/**
 * The UTC instant at which the wall clock of `timeZone` reads the given local
 * date and time. Day/month overflow rolls over (`day: 32` is the 1st of next
 * month); a wall time that does not exist (DST gap) resolves to a nearby real
 * instant instead of throwing.
 */
export function zonedTimeToUtc({
  timeZone,
  year,
  month,
  day,
  hour,
  minute,
}: { timeZone: string } & ZonedParts): Date {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wanted - offsetMs({ at: new Date(wanted), timeZone });
  // The offset at `guess` can differ from the one at `wanted` around a DST
  // change; one more pass settles it.
  guess = wanted - offsetMs({ at: new Date(guess), timeZone });
  return new Date(guess);
}

/** Minutes since local midnight of `at` in `timeZone`. */
export function localMinutes({
  at,
  timeZone,
}: {
  at: Date;
  timeZone: string;
}): number {
  const p = zonedParts({ at, timeZone });
  return p.hour * 60 + p.minute;
}

/** Whether `at` falls inside the quiet window (always false when disabled). */
export function isWithinQuietHours({
  at,
  settings,
}: {
  at: Date;
  settings: QuietHoursSettings;
}): boolean {
  if (!settings.quietHoursEnabled) return false;
  const start = hmToMinutes({ value: settings.quietStart });
  const end = hmToMinutes({ value: settings.quietEnd });
  if (start === end) return false;
  const now = localMinutes({ at, timeZone: settings.timeZone });
  return start < end ? now >= start && now < end : now >= start || now < end;
}

/**
 * The first instant at or after `at` when the quiet window is over: the next
 * time the local clock reads `quietEnd`. Only meaningful while `at` is inside
 * the window; outside it, `at` itself is returned.
 */
export function quietHoursEnd({
  at,
  settings,
}: {
  at: Date;
  settings: QuietHoursSettings;
}): Date {
  if (!isWithinQuietHours({ at, settings })) return at;
  const end = hmToMinutes({ value: settings.quietEnd });
  const local = zonedParts({ at, timeZone: settings.timeZone });
  const nowMinutes = local.hour * 60 + local.minute;
  // End is today when still ahead of the local clock, else tomorrow.
  const dayOffset = end > nowMinutes ? 0 : 1;
  return zonedTimeToUtc({
    timeZone: settings.timeZone,
    year: local.year,
    month: local.month,
    day: local.day + dayOffset,
    hour: Math.floor(end / 60),
    minute: end % 60,
  });
}

/** The next full hour (UTC) strictly after `at`. */
export function nextHourBoundary({ at }: { at: Date }): Date {
  const hour = 3_600_000;
  return new Date((Math.floor(at.getTime() / hour) + 1) * hour);
}

/** The next time the local clock reads `dailyAt`, strictly after `at`. */
export function nextDailyBoundary({
  at,
  timeZone,
  dailyAt,
}: {
  at: Date;
  timeZone: string;
  dailyAt: string;
}): Date {
  const target = hmToMinutes({ value: dailyAt });
  const local = zonedParts({ at, timeZone });
  const candidate = (dayOffset: number) =>
    zonedTimeToUtc({
      timeZone,
      year: local.year,
      month: local.month,
      day: local.day + dayOffset,
      hour: Math.floor(target / 60),
      minute: target % 60,
    });
  const today = candidate(0);
  return today.getTime() > at.getTime() ? today : candidate(1);
}

export type DeliveryDecision =
  | { kind: "send" }
  | { kind: "hold"; heldBy: HeldBy; releaseAt: Date };

/**
 * Decide whether a notification for one (user, channel) goes out now or is held.
 *
 * - A page (`urgency: "page"`) is always sent: it ignores quiet hours, digests
 *   and the recipient's critical-bypass setting.
 * - Critical bypasses everything when `criticalBypass` is on.
 * - A periodic channel (`hourly` / `daily`) always holds until its next
 *   boundary; if that boundary falls inside the quiet window (and the channel
 *   respects quiet hours) the digest moves to the end of the window.
 * - An `instant` channel holds only inside the quiet window, until it ends.
 */
export function decideDelivery({
  now,
  importance,
  urgency = "normal",
  quiet,
  channel,
}: {
  now: Date;
  importance: Importance;
  /** `page` is always sent at once: never held for quiet hours or a digest. */
  urgency?: "normal" | "page";
  quiet: QuietHoursSettings;
  channel: ChannelDeliveryPrefs;
}): DeliveryDecision {
  if (urgency === "page") return { kind: "send" };
  if (importance === "critical" && quiet.criticalBypass) {
    return { kind: "send" };
  }

  const honoursQuiet = channel.respectQuietHours && quiet.quietHoursEnabled;

  if (channel.mode === "instant") {
    if (honoursQuiet && isWithinQuietHours({ at: now, settings: quiet })) {
      return {
        kind: "hold",
        heldBy: "quiet-hours",
        releaseAt: quietHoursEnd({ at: now, settings: quiet }),
      };
    }
    return { kind: "send" };
  }

  const boundary =
    channel.mode === "hourly"
      ? nextHourBoundary({ at: now })
      : nextDailyBoundary({
          at: now,
          timeZone: quiet.timeZone,
          dailyAt: channel.dailyAt,
        });
  const releaseAt =
    honoursQuiet && isWithinQuietHours({ at: boundary, settings: quiet })
      ? quietHoursEnd({ at: boundary, settings: quiet })
      : boundary;
  return { kind: "hold", heldBy: channel.mode, releaseAt };
}
