import type { AccountSession } from "@checkstack/auth-common";
import { formatDate, formatRelativeTime, type ConfirmActionOptions } from "@checkstack/ui";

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
export function endSessionQuestion({
  session,
}: {
  session: AccountSession;
}): ConfirmActionOptions {
  if (session.kind === "oauth-client") {
    return {
      action: "disconnect",
      type: "app",
      name: session.label,
      effect: "It loses access at once and must ask for permission again to connect.",
    };
  }
  return {
    action: "signOut",
    name: session.current ? "of this browser" : session.label,
    effect: session.current
      ? "You have to sign in again to use Checkstack here."
      : "This browser is signed out at once.",
  };
}
