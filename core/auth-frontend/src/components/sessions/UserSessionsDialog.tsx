import React, { useState } from "react";
import {
  Button,
  ConfirmationModal,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  toastError,
  useToast,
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
  const toast = useToast();
  const [pending, setPending] = useState<AccountSession>();
  const [confirmAll, setConfirmAll] = useState(false);

  const { data, isLoading } = authClient.listUserSessions.useQuery(
    { userId: user?.id ?? "" },
    { enabled: !!user },
  );

  const revokeMutation = authClient.revokeUserSession.useMutation({
    onSuccess: () => {
      toast.success("Access revoked");
      setPending(undefined);
    },
    onError: (error) => {
      toastError(toast, "Failed to revoke access", error);
      setPending(undefined);
    },
  });

  const revokeAllMutation = authClient.revokeAllUserSessions.useMutation({
    onSuccess: ({ revokedBrowserSessions, revokedOAuthClients }) => {
      toast.success(
        `Revoked ${revokedBrowserSessions} session(s) and ${revokedOAuthClients} app(s)`,
      );
      setConfirmAll(false);
    },
    onError: (error) => {
      toastError(toast, "Failed to sign the user out", error);
      setConfirmAll(false);
    },
  });

  const displayName = user ? user.name || user.email : "";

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
              variant="outline"
              size="sm"
              onClick={() => setConfirmAll(true)}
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
            onRevoke={setPending}
            revokingId={revokeMutation.isPending ? pending?.id : undefined}
            subject="user"
          />
        </DialogContent>
      </Dialog>

      <ConfirmationModal
        isOpen={!!pending && !revokeMutation.isPending}
        onClose={() => setPending(undefined)}
        onConfirm={() =>
          pending &&
          user &&
          revokeMutation.mutate({
            userId: user.id,
            kind: pending.kind,
            id: pending.id,
          })
        }
        title={`Revoke ${pending?.label ?? "access"}?`}
        message={pending ? revokeConfirmationMessage({ session: pending }) : ""}
        confirmText="Revoke"
        variant="danger"
      />

      <ConfirmationModal
        isOpen={confirmAll}
        onClose={() => setConfirmAll(false)}
        onConfirm={() =>
          user &&
          revokeAllMutation.mutate({
            userId: user.id,
            includeOAuthClients: true,
          })
        }
        title={`Sign ${displayName} out everywhere?`}
        message="Every browser session and every connected OAuth / MCP app of this user is signed out immediately. They can sign in again unless their account is removed."
        confirmText="Sign out everywhere"
        variant="danger"
        isLoading={revokeAllMutation.isPending}
      />
    </>
  );
};
