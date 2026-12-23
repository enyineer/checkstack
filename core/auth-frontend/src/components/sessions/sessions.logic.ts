import type { AccountSession } from "@checkstack/auth-common";
import { formatDate, formatRelativeTime } from "@checkstack/ui";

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
  const ordered = sessions.toSorted(
    (a, b) =>
      Number(b.current) - Number(a.current) ||
      b.lastActiveAt.getTime() - a.lastActiveAt.getTime(),
  );
  if (expanded || ordered.length <= limit) {
    return { shown: ordered, hiddenCount: 0 };
  }
  return { shown: ordered.slice(0, limit), hiddenCount: ordered.length - limit };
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
  if (session.kind === "oauth-client") {
    const day = formatDate(session.expiresAt);
    return session.offlineAccess
      ? `Offline access, renews until ${day}`
      : `Signed in until ${day}`;
  }
  return `Expires ${formatRelativeTime(session.expiresAt, { style: "long", now })}`;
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
