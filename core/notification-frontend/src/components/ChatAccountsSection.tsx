import { useState } from "react";
import { Link2Off } from "lucide-react";
import { useSearchParams } from "react-router";
import {
  Alert,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  LoadingSpinner,
  SettingsSection,
  formatDateTime,
  toastError,
  toastSuccess,
  useToast,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { NotificationApi } from "@checkstack/notification-common";
import { LINK_CHANNEL_PARAM, readLinkRequestId } from "./deliverySchedule.logic";

/**
 * Settings > Personal > Notifications > Linked chat accounts: the Slack,
 * Discord and Telegram accounts whose Acknowledge button acts as you. Opening
 * the link a chat click produced (`?linkChannel=<id>`) shows a confirm dialog.
 */
export function ChatAccountsSection() {
  const client = usePluginClient(NotificationApi);
  const toast = useToast();
  const { data: accounts = [], isLoading } = client.listMyChatAccounts.useQuery(
    {},
  );
  const unlink = client.unlinkMyChatAccount.useMutation({
    onSuccess: () => {
      toastSuccess(toast, "Chat account unlinked");
    },
    onError: (error) => {
      toastError(toast, "Could not unlink the account", error);
    },
  });

  return (
    <>
      <ChatLinkConfirmDialog />
      <SettingsSection
        id="chat-accounts"
        title="Linked chat accounts"
        description="The Acknowledge button on chat messages acts as you in Checkstack, with your own permissions. Click it once in a chat app and follow the link to connect that account."
      >
        {isLoading ? (
          <LoadingSpinner />
        ) : accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No chat accounts are linked. They appear here after you click an
            Acknowledge button in Slack, Discord or Telegram and confirm the
            link.
          </p>
        ) : (
          <div className="space-y-2">
            {accounts.map((account) => (
              <Card
                key={`${account.strategyId}:${account.externalUserId}`}
                className="flex items-center justify-between gap-3 bg-card p-[var(--d-pad)]"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {account.channelName}
                    {account.displayName ? `: ${account.displayName}` : ""}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {account.externalUserId} - linked{" "}
                    {formatDateTime(account.linkedAt)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={unlink.isPending}
                  onClick={() => {
                    unlink.mutate({
                      strategyId: account.strategyId,
                      externalUserId: account.externalUserId,
                    });
                  }}
                >
                  <Link2Off className="mr-1.5 h-3.5 w-3.5" />
                  Unlink
                </Button>
              </Card>
            ))}
          </div>
        )}
      </SettingsSection>
    </>
  );
}

/** The confirm step of linking: only the signed-in person can bind the account. */
function ChatLinkConfirmDialog() {
  const client = usePluginClient(NotificationApi);
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const requestId = readLinkRequestId({ search: params.toString() });
  const [result, setResult] = useState<string | undefined>();

  const { data: request, isLoading } = client.getChatLinkRequest.useQuery(
    { id: requestId ?? "" },
    { enabled: requestId !== undefined, gcTime: 0 },
  );

  const close = () => {
    const next = new URLSearchParams(params);
    next.delete(LINK_CHANNEL_PARAM);
    setParams(next, { replace: true });
    setResult(undefined);
  };

  const confirm = client.confirmChatLink.useMutation({
    onSuccess: (data) => {
      if (data.status === "linked") {
        toastSuccess(toast, "Chat account linked");
        close();
      } else if (data.status === "linked-to-other-user") {
        setResult(
          "This chat account is already linked to another Checkstack user. Ask them to unlink it first.",
        );
      } else {
        setResult("This link expired. Click the button in chat again.");
      }
    },
    onError: (error) => {
      toastError(toast, "Could not link the account", error);
    },
  });

  if (!requestId) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent size="default">
        <DialogHeader>
          <DialogTitle>Link your chat account</DialogTitle>
          <DialogDescription>
            Confirm that this chat account is yours. Its Acknowledge button
            will then act as you, with your permissions.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <LoadingSpinner />
        ) : request ? (
          <div className="rounded-md border border-border bg-surface-inset p-3 text-sm">
            <p className="font-medium">{request.channelName}</p>
            <p className="text-muted-foreground">
              {request.displayName ?? request.externalUserId}
            </p>
          </div>
        ) : (
          <Alert variant="warning">
            This link is no longer valid. Click the Acknowledge button in chat
            again to get a new one.
          </Alert>
        )}
        {result && <Alert variant="error">{result}</Alert>}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {request ? "Cancel" : "Close"}
          </Button>
          {request && (
            <Button
              disabled={confirm.isPending}
              onClick={() => {
                confirm.mutate({ id: request.id });
              }}
            >
              {confirm.isPending ? "Linking..." : "Link this account"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
