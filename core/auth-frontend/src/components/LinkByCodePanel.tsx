import React, { useState } from "react";
import { KeyRound, Send } from "lucide-react";
import { AuthApi, type PendingLink } from "@checkstack/auth-common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  Alert,
  AlertDescription,
  Button,
  Input,
  Label,
} from "@checkstack/ui";
import {
  confirmLinkCodeErrorText,
  linkCodePanelView,
  normalizeTypedCode,
  sendLinkCodeErrorText,
} from "./link-by-code.logic";

/**
 * "Send me a code" on the "Waiting for approval" page: the owner of the
 * existing account approves this sign-in with a code sent to a channel that
 * account confirmed before. Only the browser that made the sign-in holds the
 * (HttpOnly) link-flow cookie, so the panel is empty anywhere else. The page
 * owns the status query so a denial can replace the whole waiting state.
 */
export const LinkByCodePanel: React.FC<{
  /** The pending sign-in of this browser, read (and polled) by the page. */
  pending: PendingLink | undefined;
}> = ({ pending }) => {
  const authClient = usePluginClient(AuthApi);
  const sendMutation = authClient.sendLinkCode.useMutation();
  const confirmMutation = authClient.confirmLinkCode.useMutation();

  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [sentTo, setSentTo] = useState<string | undefined>();

  const view = linkCodePanelView({ pending });
  if (view.kind === "none") return null;

  if (view.kind === "admin-only") {
    return (
      <p className="mt-4 text-sm text-muted-foreground">
        Your existing account has no verified email address or linked chat
        account to send a code to, so an administrator has to approve this
        sign-in ({view.providerName} as {view.assertedIdentity}).
      </p>
    );
  }

  const channelId = selectedId ?? view.channels[0]?.id;
  const openChannel =
    view.channels.find((c) => c.id === sentTo) ?? view.codeSentTo;

  const send = () => {
    if (!channelId) return;
    setError(undefined);
    sendMutation.mutate(
      { channelId },
      {
        onSuccess: (result) => {
          if (result.ok) {
            setSentTo(channelId);
            setCode("");
          } else {
            setError(sendLinkCodeErrorText({ result }));
          }
        },
        onError: () => setError("The code could not be sent. Try again."),
      },
    );
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    confirmMutation.mutate(
      { code },
      {
        onSuccess: (result) => {
          if (result.ok) {
            // The response carried the session cookies: start the app.
            globalThis.location.href = "/";
          } else {
            setError(confirmLinkCodeErrorText({ result }));
          }
        },
        onError: () => setError("The code could not be checked. Try again."),
      },
    );
  };

  return (
    <div className="mt-4 space-y-4 rounded-md border border-border bg-card p-4">
      <div className="space-y-1">
        <p className="text-sm font-medium">Is the existing account yours?</p>
        <p className="text-sm text-muted-foreground">
          Approve this sign-in ({view.providerName} as {view.assertedIdentity})
          yourself with a code sent to your existing account. No administrator
          is needed.
        </p>
      </div>

      {view.channels.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Send the code to</legend>
          {view.channels.map((channel) => (
            <Label
              key={channel.id}
              className="font-normal leading-normal flex items-center gap-2 text-sm"
            >
              <input
                type="radio"
                name="link-code-channel"
                value={channel.id}
                checked={channelId === channel.id}
                onChange={() => setSelectedId(channel.id)}
              />
              {channel.label}
            </Label>
          ))}
        </fieldset>
      )}

      <Button
        variant={openChannel ? "secondary" : "primary"}
        onClick={send}
        disabled={!channelId || sendMutation.isPending}
      >
        <Send className="mr-2 h-4 w-4" />
        {openChannel
          ? "Send a new code"
          : view.channels.length === 1
            ? `Send me a code (${view.channels[0].label})`
            : "Send me a code"}
      </Button>

      {openChannel && (
        <form className="space-y-2" onSubmit={submit}>
          <Label htmlFor="link-code">
            Enter the code sent to {openChannel.label}
          </Label>
          <div className="flex gap-2">
            <Input
              id="link-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              value={code}
              onChange={(e) => setCode(normalizeTypedCode({ value: e.target.value }))}
            />
            <Button
              type="submit"
              disabled={code.length !== 6 || confirmMutation.isPending}
            >
              <KeyRound className="mr-2 h-4 w-4" />
              Confirm
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Only enter a code you asked for just now. Never share it with
            anyone.
          </p>
        </form>
      )}

      {error && (
        <Alert variant="error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
};
