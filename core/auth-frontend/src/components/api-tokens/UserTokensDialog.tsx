import React from "react";
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  LoadingSpinner,
  QueryBoundary,
  useConfirm,
} from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, type PersonalAccessToken } from "@checkstack/auth-common";
import { sortTokens } from "./apiTokens.logic";
import { tokenColumns } from "./ApiTokensPage";

export interface UserTokensDialogProps {
  /** The user whose tokens are shown; `undefined` closes the dialog. */
  user?: { id: string; name?: string; email: string };
  onClose: () => void;
}

/**
 * Admin view of one user's API tokens (never the token itself). The parent
 * only offers it to callers holding `auth.users.manage`, the rule every
 * procedure used here is gated on.
 */
export const UserTokensDialog: React.FC<UserTokensDialogProps> = ({ user, onClose }) => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();
  const tokensRead = authClient.listUserAccessTokens.useGatedQuery(
    { userId: user?.id ?? "" },
    { enabled: !!user },
  );
  const revokeMutation = authClient.revokeUserAccessTokens.useMutation({
    toast: {
      ok: ({ revoked }) => `Revoked ${countLabel({ count: revoked, singular: "token" })}.`,
      fail: "Could not revoke the token",
    },
  });
  const displayName = user ? user.name || user.email : "";
  const now = React.useMemo(() => new Date(), []);

  const requestRevoke = async (token?: PersonalAccessToken) => {
    if (!user) return;
    const confirmed = await confirm.confirmAction({
      action: "revoke",
      type: token ? "token" : "all tokens",
      name: token ? token.name : `every API token of ${displayName}`,
      effect: "Anything that uses it stops working at once. This cannot be undone.",
    });
    if (confirmed) revokeMutation.mutate({ userId: user.id, tokenId: token?.id });
  };

  const active =
    readyData(tokensRead)?.tokens.filter((token) => token.status === "active") ?? [];

  return (
    <Dialog open={!!user} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>API tokens of {displayName}</DialogTitle>
          <DialogDescription>
            Scripts and programs that act as this person.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void requestRevoke()}
            disabled={active.length === 0 || revokeMutation.isPending}
          >
            Revoke all
          </Button>
        </div>
        <QueryBoundary
          query={tokensRead}
          resource="API tokens"
          loading={
            <div className="flex justify-center py-6">
              <LoadingSpinner />
            </div>
          }
          isEmpty={(data) => data.tokens.length === 0}
          empty={<p className="text-sm text-muted-foreground">This person has no API tokens.</p>}
        >
          {(data) => (
            <DataTable
              noun={{ singular: "API token", plural: "API tokens" }}
              data={sortTokens(data.tokens)}
              columns={tokenColumns({ now, onRevoke: (token) => void requestRevoke(token) })}
              getRowId={(token) => token.id}
            />
          )}
        </QueryBoundary>
      </DialogContent>
    </Dialog>
  );
};
