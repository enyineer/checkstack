import { useState } from "react";
import { LinkHorizontalOff} from "lucide-react";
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
  Input,
  Label,
  LoadingSpinner,
  QueryErrorState,
  SettingsSection,
  formatDateTime,
  toastSuccess,
  useToast,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { NotificationApi } from "@checkstack/notification-common";
import {
  LINK_CHANNEL_PARAM,
  LINK_CLICKER_PARAM,
  readLinkClicker,
  readLinkRequestId,
} from "./deliverySchedule.logic";
import { chatLinkResultMessage, isCompleteChatLinkCode } from "./chatLink.logic";

/**
 * Settings > Personal > Notifications > Linked chat accounts: the Slack,
 * Discord and Telegram accounts whose Acknowledge button acts as you. Opening
 * the link a chat click produced (`?linkChannel=<id>`) asks for the code the
 * click reply showed.
 */
export function ChatAccountsSection() {
  const client = usePluginClient(NotificationApi);
  const accountsRead = client.listMyChatAccounts.useGatedQuery({});
  const unlink = client.unlinkMyChatAccount.useMutation({
    toast: { ok: "Chat account unlinked", fail: "Could not unlink the account" },
  });

  return (
    <>
      <ChatLinkConfirmDialog />
      <SettingsSection
        id="chat-accounts"
        title="Linked chat accounts"
        description="The Acknowledge button on chat messages acts as you in Checkstack, with your own permissions. Click it once in a chat app, open the link it replies with and enter its code to connect that account."
      >
        {accountsRead.state === "denied" || accountsRead.state === "idle" ? null : accountsRead.state === "loading" ? (
          <LoadingSpinner />
        ) : accountsRead.state === "error" ? (
          <QueryErrorState
            error={accountsRead.error}
            resource="linked chat accounts"
            onRetry={() => void accountsRead.refetch()}
          />
        ) : accountsRead.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No chat accounts are linked. They appear here after you click an
            Acknowledge button in Slack, Discord or Telegram and enter the code
            it replies with.
          </p>
        ) : (
          <div className="space-y-2">
            {accountsRead.data.map((account) => (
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
                  variant="secondary"
                  size="sm"
                  disabled={unlink.isPending}
                  onClick={() => {
                    unlink.mutate({
                      strategyId: account.strategyId,
                      externalUserId: account.externalUserId,
                    });
                  }}
                >
                  <LinkHorizontalOff className="mr-1.5 h-3.5 w-3.5" />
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

/**
 * The confirm step of linking: the signed-in recipient of the button enters
 * the code the chat reply showed, proving they hold that chat account. A team
 * channel click's link (`clicker`) carries no code: the signed-in person
 * claims the chat account first, and its next click gets a code that names
 * them and only they can enter.
 */
function ChatLinkConfirmDialog() {
  const client = usePluginClient(NotificationApi);
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const requestId = readLinkRequestId({ search: params.toString() });
  // Team channel buttons: the code is bound to the clicking chat account.
  const clicker = readLinkClicker({ search: params.toString() });
  const [code, setCode] = useState("");
  const [result, setResult] = useState<string | undefined>();
  const [claimedChannel, setClaimedChannel] = useState<string | undefined>();

  const requestRead = client.getChatLinkRequest.useGatedQuery(
    { id: requestId ?? "", ...(clicker ? { clicker } : {}) },
    { enabled: requestId !== undefined, gcTime: 0 },
  );
  const request = readyData(requestRead);
  const isLoading = requestRead.state === "loading";

  const close = () => {
    const next = new URLSearchParams(params);
    next.delete(LINK_CHANNEL_PARAM);
    next.delete(LINK_CLICKER_PARAM);
    setParams(next, { replace: true });
    setResult(undefined);
    setCode("");
    setClaimedChannel(undefined);
  };

  const claim = client.claimChatLink.useMutation({
    toast: { fail: "Could not claim the account" },
    onSuccess: (data) => {
      if (data.status === "claimed") {
        setClaimedChannel(data.channelName);
        return;
      }
      setResult(
        "This link is no longer valid. Click the button in chat again to get a new one.",
      );
    },
  });

  const confirm = client.confirmChatLink.useMutation({
    toast: { fail: "Could not link the account" },
    onSuccess: (data) => {
      if (data.status === "linked") {
        toastSuccess(toast, "Chat account linked");
        close();
        return;
      }
      setResult(chatLinkResultMessage({ result: data }));
    },
  });

  if (!requestId) return null;
  const pending = request?.status === "pending" ? request : undefined;
  if (clicker && pending) {
    const chatAccount = pending.displayName ?? pending.externalUserId;
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent size="default">
          <DialogHeader>
            <DialogTitle>Is this your chat account?</DialogTitle>
            <DialogDescription>
              Linking lets this chat account's Acknowledge button act as you,
              with your permissions.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-border bg-surface-inset p-3 text-sm">
            <p className="font-medium">{pending.channelName}</p>
            <p className="text-lg font-semibold">{chatAccount}</p>
          </div>
          {claimedChannel ? (
            <Alert variant="info">
              Now click the button in {claimedChannel} again. Its reply names
              you and shows a code; open the link in that reply and enter the
              code to finish.
            </Alert>
          ) : (
            <Alert variant="warning">
              Only continue if you clicked the button in {pending.channelName}{" "}
              yourself, as {chatAccount}. If someone sent you this link, close
              it: whoever controls that chat account could act as you.
            </Alert>
          )}
          {result && <Alert variant="error">{result}</Alert>}
          <DialogFooter>
            <Button variant="secondary" onClick={close}>
              {claimedChannel ? "Close" : "Cancel"}
            </Button>
            {!claimedChannel && (
              <Button
                disabled={claim.isPending}
                onClick={() => {
                  setResult(undefined);
                  claim.mutate({ id: pending.id, clicker });
                }}
              >
                {claim.isPending ? "Confirming..." : `Yes, ${chatAccount} is me`}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  const canSubmit =
    pending !== undefined &&
    isCompleteChatLinkCode({ code }) &&
    !confirm.isPending;
  const submit = () => {
    if (!pending || !canSubmit) return;
    setResult(undefined);
    confirm.mutate({ id: pending.id, code });
  };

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
            Enter the code the chat reply showed. The account's Acknowledge
            button will then act as you, with your permissions.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <LoadingSpinner />
        ) : pending ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="rounded-md border border-border bg-surface-inset p-3 text-sm">
              <p className="font-medium">{pending.channelName}</p>
              <p className="text-muted-foreground">
                {pending.displayName ?? pending.externalUserId}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="chat-link-code">Code</Label>
              <Input
                id="chat-link-code"
                autoFocus
                autoComplete="one-time-code"
                inputMode="numeric"
                placeholder="123 456"
                maxLength={20}
                value={code}
                onChange={(event) => {
                  setCode(event.target.value);
                }}
              />
            </div>
          </form>
        ) : requestRead.state === "error" ? (
          <QueryErrorState
            error={requestRead.error}
            resource="the link request"
            onRetry={() => void requestRead.refetch()}
          />
        ) : (
          <Alert variant="warning">
            {request?.status === "other-user"
              ? "This link was sent for another Checkstack account. Sign in as the person the alert was sent to."
              : "This link is no longer valid. Click the Acknowledge button in chat again to get a new code."}
          </Alert>
        )}
        {result && <Alert variant="error">{result}</Alert>}
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            {pending ? "Cancel" : "Close"}
          </Button>
          {pending && (
            <Button disabled={!canSubmit} onClick={submit}>
              {confirm.isPending ? "Linking..." : "Link this account"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
