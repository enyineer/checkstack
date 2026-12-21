import type { AccountSession } from "@checkstack/auth-common";

/** Split an account's sign-ins into the two groups the UI shows. */
export function groupAccountSessions({
  sessions,
}: {
  sessions: AccountSession[];
}): { browser: AccountSession[]; oauthClients: AccountSession[] } {
  return {
    browser: sessions.filter((s) => s.kind === "browser"),
    oauthClients: sessions.filter((s) => s.kind === "oauth-client"),
  };
}

/** How many sign-ins a group lists before "Show all". */
export const SESSION_PREVIEW_LIMIT = 5;

/**
 * The sign-ins a group shows: this browser first, then the most recently
 * active, cut to {@link SESSION_PREVIEW_LIMIT} until the person expands it.
 */
export function visibleSessions({
  sessions,
  expanded,
  limit = SESSION_PREVIEW_LIMIT,
}: {
  sessions: AccountSession[];
  expanded: boolean;
  limit?: number;
}): { shown: AccountSession[]; hiddenCount: number } {
  const ordered = [...sessions].sort(
    (a, b) =>
      Number(b.current) - Number(a.current) ||
      b.lastActiveAt.getTime() - a.lastActiveAt.getTime(),
  );
  if (expanded || ordered.length <= limit) {
    return { shown: ordered, hiddenCount: 0 };
  }
  return { shown: ordered.slice(0, limit), hiddenCount: ordered.length - limit };
}

const UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

/** "5 minutes ago" / "in 3 days" / "just now", relative to `now`. */
export function formatRelativeTime({
  date,
  now = new Date(),
}: {
  date: Date;
  now?: Date;
}): string {
  const diff = date.getTime() - now.getTime();
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return format.format(Math.round(diff / ms), unit);
  }
  return "just now";
}

/** One-line summary of when a sign-in ends. */
export function describeSessionExpiry({
  session,
  now = new Date(),
}: {
  session: AccountSession;
  now?: Date;
}): string {
  if (!session.expiresAt) {
    return session.kind === "oauth-client"
      ? "Authorized, no active tokens"
      : "No expiry";
  }
  const relative = formatRelativeTime({ date: session.expiresAt, now });
  if (session.kind === "oauth-client") {
    return session.offlineAccess
      ? `Offline access, renews until ${relative}`
      : `Signed in until ${relative}`;
  }
  return `Expires ${relative}`;
}

/** Confirmation copy for revoking one sign-in. */
export function revokeConfirmationMessage({
  session,
}: {
  session: AccountSession;
}): string {
  if (session.kind === "oauth-client") {
    return `"${session.label}" loses access immediately: its access and refresh tokens stop working and it must ask for permission again to reconnect.`;
  }
  return session.current
    ? "This signs you out of this browser."
    : `The ${session.label} session is signed out immediately.`;
}
