import React from "react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  useConfirm,
} from "@checkstack/ui";
import { LogOut, ShieldCheck } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  authRoutes,
  type AccountSession,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { SessionList } from "./SessionList";
import { revokeConfirmationMessage } from "./sessions.logic";

/**
 * "Sessions and connected apps" on the profile page: every browser session and
 * OAuth / MCP client of the signed-in user, each revocable, plus "sign out of
 * all other sessions". Self-service procedures only (always scoped to the
 * caller), so no access gate beyond being signed in.
 */
export const MySessionsCard: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();

  const sessionsRead = authClient.listMySessions.useGatedQuery({});

  const revokeMutation = authClient.revokeMySession.useMutation({
    toast: { ok: (result) => result.revoked ? "Access revoked" : "That sign-in had already ended", fail: "Failed to revoke access" },
  });

  const revokeAllMutation = authClient.revokeAllMyOtherSessions.useMutation({
    toast: { ok: ({ revokedBrowserSessions, revokedOAuthClients }) => `Signed out of ${revokedBrowserSessions} other session(s) and ${revokedOAuthClients} app(s)`, fail: "Failed to sign out other sessions" },
  });

  const requestRevoke = async (session: AccountSession) => {
    const confirmed = await confirm({
      title: session.current
        ? "Sign out of this browser?"
        : `Revoke ${session.label}?`,
      description: revokeConfirmationMessage({ session }),
      confirmLabel: session.current ? "Sign out" : "Revoke",
      variant: "danger",
    });
    if (!confirmed) return;
    revokeMutation.mutate(
      { kind: session.kind, id: session.id },
      {
        onSuccess: () => {
          if (session.kind === "browser" && session.current) {
            // This browser's own session is gone: leave via a full reload so no
            // cached signed-in state survives.
            globalThis.location.assign(resolveRoute(authRoutes.routes.login));
          }
        },
      },
    );
  };

  const requestRevokeAll = async () => {
    const confirmed = await confirm({
      title: "Sign out of all other sessions?",
      description:
        "Every other browser session and every connected OAuth / MCP app is signed out immediately, including apps with offline access. This browser stays signed in.",
      confirmLabel: "Sign out everywhere else",
      variant: "danger",
    });
    if (confirmed) revokeAllMutation.mutate({ includeOAuthClients: true });
  };

  // Enables "sign out of all other sessions" only for known other sessions.
  const others = (readyData(sessionsRead)?.sessions ?? []).filter(
    (s) => !s.current,
  );

  return (
    <Card className="w-full bg-card">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              Sessions and connected apps
            </CardTitle>
            <CardDescription>
              Everywhere your account is signed in. Revoke anything you don't
              recognize.
            </CardDescription>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void requestRevokeAll()}
            disabled={others.length === 0 || revokeAllMutation.isPending}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign out of all other sessions
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <SessionList
          read={sessionsRead}
          onRevoke={(session) => void requestRevoke(session)}
          revokingId={
            revokeMutation.isPending ? revokeMutation.variables?.id : undefined
          }
        />
      </CardContent>
    </Card>
  );
};
