import React from "react";
import {
  Button,
  useConfirm,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@checkstack/ui";
import { LogOut } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, type AccountSession } from "@checkstack/auth-common";
import { SessionList } from "./SessionList";
import { revokeConfirmationMessage } from "./sessions.logic";

export interface UserSessionsDialogProps {
  /** The user whose sessions are shown; `undefined` closes the dialog. */
  user?: { id: string; name?: string; email: string };
  onClose: () => void;
}

/**
 * Admin view of one user's browser sessions and connected apps. The parent
 * only offers it to callers holding `auth.users.manage`, the rule every
 * procedure used here is gated on.
 */
export const UserSessionsDialog: React.FC<UserSessionsDialogProps> = ({
  user,
  onClose,
}) => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();

  const { data, isLoading } = authClient.listUserSessions.useQuery(
    { userId: user?.id ?? "" },
    { enabled: !!user },
  );

  const revokeMutation = authClient.revokeUserSession.useMutation({
    toast: { ok: "Access revoked", fail: "Failed to revoke access" },
  });

  const revokeAllMutation = authClient.revokeAllUserSessions.useMutation({
    toast: { ok: ({ revokedBrowserSessions, revokedOAuthClients }) => `Revoked ${revokedBrowserSessions} session(s) and ${revokedOAuthClients} app(s)`, fail: "Failed to sign the user out" },
  });

  const displayName = user ? user.name || user.email : "";

  const requestRevoke = async (session: AccountSession) => {
    if (!user) return;
    const confirmed = await confirm({
      title: `Revoke ${session.label}?`,
      description: revokeConfirmationMessage({ session }),
      confirmLabel: "Revoke",
      variant: "danger",
    });
    if (confirmed) {
      revokeMutation.mutate({
        userId: user.id,
        kind: session.kind,
        id: session.id,
      });
    }
  };

  const requestRevokeAll = async () => {
    if (!user) return;
    const confirmed = await confirm({
      title: `Sign ${displayName} out everywhere?`,
      description:
        "Every browser session and every connected OAuth / MCP app of this user is signed out immediately. They can sign in again unless their account is removed.",
      confirmLabel: "Sign out everywhere",
      variant: "danger",
    });
    if (confirmed) {
      revokeAllMutation.mutate({ userId: user.id, includeOAuthClients: true });
    }
  };

  return (
    <>
      <Dialog open={!!user} onOpenChange={(open) => !open && onClose()}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Sessions of {displayName}</DialogTitle>
            <DialogDescription>
              Browser sessions and OAuth / MCP apps signed in as this user.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void requestRevokeAll()}
              disabled={
                (data?.sessions.length ?? 0) === 0 ||
                revokeAllMutation.isPending
              }
            >
              <LogOut className="mr-2 h-4 w-4" />
              Sign out everywhere
            </Button>
          </div>
          <SessionList
            sessions={data?.sessions}
            isLoading={isLoading}
            onRevoke={(session) => void requestRevoke(session)}
            revokingId={
              revokeMutation.isPending ? revokeMutation.variables?.id : undefined
            }
            subject="user"
          />
        </DialogContent>
      </Dialog>
    </>
  );
};
