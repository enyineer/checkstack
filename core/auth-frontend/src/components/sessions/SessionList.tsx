import React from "react";
import {
  Badge,
  Button,
  formatRelativeTime,
  LoadingSpinner,
  QueryBoundary,
  Subheading,
} from "@checkstack/ui";
import type { GatedRead } from "@checkstack/frontend-api";
import { Monitor, Plug } from "lucide-react";
import type { AccountSession } from "@checkstack/auth-common";
import {
  describeScopes,
  describeSessionExpiry,
  groupAccountSessions,
  SESSION_PREVIEW_LIMIT,
  visibleSessions,
} from "./sessions.logic";

export interface SessionListProps {
  /**
   * The sessions read. A failed read shows the error, never "not signed in to
   * any browser"; a denied one renders nothing.
   */
  read: GatedRead<{ sessions: AccountSession[] }>;
  /** Ask to revoke one sign-in (the caller shows the confirmation). */
  onRevoke: (session: AccountSession) => void;
  /** The sign-in whose revocation is in flight, if any. */
  revokingId?: string;
  /** Whose sessions these are, for empty-state copy ("You" vs a user). */
  subject?: "self" | "user";
}

const SessionRow: React.FC<{
  session: AccountSession;
  onRevoke: (session: AccountSession) => void;
  revoking: boolean;
}> = ({ session, onRevoke, revoking }) => {
  const Icon = session.kind === "browser" ? Monitor : Plug;
  const details = [
    session.ipAddress,
    `Active ${formatRelativeTime(session.lastActiveAt)}`,
    describeSessionExpiry({ session }),
  ].filter(Boolean);

  return (
    <li className="flex items-start justify-between gap-3 p-3">
      <div className="flex min-w-0 items-start gap-3">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-inset text-muted-foreground"
          aria-hidden
        >
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium">
              {session.label}
            </span>
            {session.current && <Badge variant="secondary">This browser</Badge>}
            {session.offlineAccess && (
              <Badge variant="outline">Stays connected</Badge>
            )}
          </div>
          {/* An IPv6 address is one long word. */}
          <p className="break-words text-xs text-muted-foreground">{details.join(" · ")}</p>
          {session.kind === "oauth-client" && session.scopes.length > 0 && (
            <p className="break-words text-xs text-muted-foreground">
              {describeScopes({ scopes: session.scopes })}
            </p>
          )}
        </div>
      </div>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => onRevoke(session)}
        disabled={revoking}
        aria-label={session.kind === "oauth-client" ? `Disconnect ${session.label}` : `Sign out ${session.label}`}
      >
        {session.kind === "oauth-client"
          ? revoking ? "Disconnecting..." : "Disconnect"
          : revoking ? "Signing out..." : "Sign out"}
      </Button>
    </li>
  );
};

const SessionGroup: React.FC<{
  title: string;
  empty: string;
  sessions: AccountSession[];
  onRevoke: (session: AccountSession) => void;
  revokingId?: string;
}> = ({ title, empty, sessions, onRevoke, revokingId }) => {
  const [expanded, setExpanded] = React.useState(false);
  const { shown, hiddenCount } = visibleSessions({ sessions, expanded });
  return (
    <section className="space-y-2">
      <Subheading count={sessions.length}>{title}</Subheading>
      {sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <>
          <ul className="divide-y divide-border/60 rounded-md border border-border/70 bg-card">
            {shown.map((session) => (
              <SessionRow
                key={`${session.kind}:${session.id}`}
                session={session}
                onRevoke={onRevoke}
                revoking={revokingId === session.id}
              />
            ))}
          </ul>
          {(hiddenCount > 0 || expanded) && sessions.length > SESSION_PREVIEW_LIMIT && (
            <Button
              variant="link"
              size="sm"
              className="h-auto px-0"
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? "Show fewer" : `Show all (${sessions.length})`}
            </Button>
          )}
        </>
      )}
    </section>
  );
};

/**
 * Browser sessions and connected apps of one account, each with a
 * button that ends it. Shared by the profile page and the admin user view.
 */
export const SessionList: React.FC<SessionListProps> = ({
  read,
  onRevoke,
  revokingId,
  subject = "self",
}) => (
  <QueryBoundary
    query={read}
    resource="sessions"
    loading={
      <div className="flex justify-center py-6">
        <LoadingSpinner />
      </div>
    }
  >
    {({ sessions }) => (
      <SessionGroups
        sessions={sessions}
        onRevoke={onRevoke}
        revokingId={revokingId}
        subject={subject}
      />
    )}
  </QueryBoundary>
);

const SessionGroups: React.FC<
  Omit<SessionListProps, "read"> & { sessions: AccountSession[] }
> = ({ sessions, onRevoke, revokingId, subject = "self" }) => {
  const { browser, oauthClients } = groupAccountSessions({ sessions });
  const who = subject === "self" ? "You are" : "This person is";
  return (
    <div className="space-y-6">
      <SessionGroup
        title="Browser sessions"
        empty={`${who} not signed in to any browser.`}
        sessions={browser}
        onRevoke={onRevoke}
        revokingId={revokingId}
      />
      <SessionGroup
        title="Connected apps"
        empty="No apps are connected."
        sessions={oauthClients}
        onRevoke={onRevoke}
        revokingId={revokingId}
      />
    </div>
  );
};
