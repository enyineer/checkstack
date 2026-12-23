import { useState } from "react";
import { AlertCircle, CheckCircle2, LogIn, Send } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  Input,
  Label,
  Spinner,
  formatDate,
  useToast,
  toastSuccess,
  FormError,
  Panel,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  NotificationApi,
  type MyChannelIdentity,
} from "@checkstack/notification-common";
import {
  afterConfirmCode,
  afterStartCode,
  emailNotice,
  identityView,
  sourceLabel,
} from "./channelIdentity.logic";

export interface ChannelIdentityPanelProps {
  identity: MyChannelIdentity;
}

/**
 * The person's address on a personal channel (Backstage, ...): connected,
 * paused, a suggestion to answer, or the ways to connect (sign in, or type the
 * address and confirm it with a code sent there). Nothing is sent to the
 * channel until the person connected.
 */
export function ChannelIdentityPanel({ identity }: ChannelIdentityPanelProps) {
  const client = usePluginClient(NotificationApi);
  const toast = useToast();
  const channel = identity.displayName;
  const [input, setInput] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<{ challengeId: string; sentTo: string } | undefined>();
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | undefined>();

  const startCode = client.startChannelIdentityCode.useMutation({
    onSuccess: (result) => {
      const step = afterStartCode({ result, channel });
      if (step.kind === "enter-code") {
        setPending({ challengeId: step.challengeId, sentTo: step.sentTo });
        setMessage(undefined);
      } else {
        setMessage({ tone: "error", text: step.message });
      }
    },
  });
  const confirmCode = client.confirmChannelIdentityCode.useMutation({
    onSuccess: (result) => {
      const outcome = afterConfirmCode({ result });
      if (outcome.kind === "connected") {
        setPending(undefined);
        setCode("");
        setMessage(undefined);
        toastSuccess(toast, outcome.message);
      } else {
        if (outcome.kind === "restart") setPending(undefined);
        setMessage({ tone: "error", text: outcome.message });
      }
    },
  });
  const respond = client.respondToChannelIdentitySuggestion.useMutation({
    onSuccess: (result) => {
      if (result.status === "needs-code") {
        startCode.mutate({ strategyId: identity.strategyId });
      } else if (result.status === "connected") {
        toastSuccess(toast, `${channel} alerts are on.`);
      }
    },
  });
  const signIn = client.startChannelIdentitySignIn.useMutation({
    toast: { fail: `Could not start Sign in with ${channel}` },
    onSuccess: ({ authUrl }) => {
      globalThis.location.href = authUrl;
    },
  });
  const disconnect = client.disconnectChannelIdentity.useMutation({
    toast: { ok: `Disconnected from ${channel}`, fail: "Failed to disconnect" },
  });

  const view = identityView({ identity });
  const busy =
    startCode.isPending || confirmCode.isPending || respond.isPending || signIn.isPending;
  const notice = emailNotice(identity);

  const startSignIn = () =>
    signIn.mutate({ strategyId: identity.strategyId, returnUrl: globalThis.location.pathname });

  return (
    <div className="space-y-3 border-t bg-surface-inset p-4">
      {view === "connected" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4 text-success" />
            <span>
              Connected as <span className="font-mono">{identity.address}</span> (
              {sourceLabel({ source: identity.source, channel })}
              {identity.verifiedAt ? `, ${formatDate(identity.verifiedAt)}` : ""})
            </span>
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => disconnect.mutate({ strategyId: identity.strategyId })}
            disabled={disconnect.isPending}
          >
            Disconnect
          </Button>
        </div>
      )}

      {view === "paused" && (
        <Alert variant="warning">
          <AlertIcon>
            <AlertCircle className="h-4 w-4" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>{channel} alerts are paused</AlertTitle>
            <AlertDescription>{identity.reason}</AlertDescription>
          </AlertContent>
        </Alert>
      )}

      {view === "suggested" && identity.suggestion && !pending && (
        <Panel className="space-y-2">
          <p className="text-sm">
            We found you in {channel} as{" "}
            <span className="font-mono">{identity.suggestion.address}</span>
            {identity.suggestion.displayName ? ` (${identity.suggestion.displayName})` : ""}.
            {identity.suggestion.vouched
              ? " Your administrator matched it for you."
              : ` To make sure it is you, we send a code to your ${channel} inbox.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => respond.mutate({ strategyId: identity.strategyId, response: "turn-on" })}
              disabled={busy}
            >
              {busy ? <Spinner size="sm" /> : "Turn on"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => respond.mutate({ strategyId: identity.strategyId, response: "not-me" })}
              disabled={busy}
            >
              Not me
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => respond.mutate({ strategyId: identity.strategyId, response: "later" })}
              disabled={busy}
            >
              Later
            </Button>
          </div>
        </Panel>
      )}

      {pending && (
        <form noValidate
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            confirmCode.mutate({
              strategyId: identity.strategyId,
              challengeId: pending.challengeId,
              code,
            });
          }}
        >
          <Label htmlFor={`identity-code-${identity.strategyId}`}>
            We sent a 6-digit code to <span className="font-mono">{pending.sentTo}</span> in{" "}
            {channel}. Enter it here.
          </Label>
          <div className="flex gap-2">
            <Input
              id={`identity-code-${identity.strategyId}`}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="w-40"
            />
            <Button type="submit" size="sm" disabled={busy || code.trim().length === 0}>
              Confirm
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPending(undefined)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {(view === "connect" || view === "paused" || view === "snoozed") && !pending && (
        <div className="space-y-3">
          {notice && view === "connect" && (
            <p className="text-sm text-warning">{notice}</p>
          )}
          {identity.canSignIn && (
            <Button size="sm" onClick={startSignIn} disabled={busy}>
              <LogIn className="mr-1 h-4 w-4" />
              Sign in with {channel}
            </Button>
          )}
          <form noValidate
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              startCode.mutate({ strategyId: identity.strategyId, input });
            }}
          >
            <Label htmlFor={`identity-input-${identity.strategyId}`}>
              {identity.canSignIn ? "Or enter" : "Enter"} your {channel} user
            </Label>
            <div className="flex gap-2">
              <Input
                id={`identity-input-${identity.strategyId}`}
                placeholder={identity.inputHint}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                className="max-w-sm"
              />
              <Button type="submit" size="sm" variant="secondary" disabled={busy || input.trim().length === 0}>
                <Send className="mr-1 h-4 w-4" />
                Send code
              </Button>
            </div>
          </form>
          {view === "snoozed" && identity.suggestion && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => respond.mutate({ strategyId: identity.strategyId, response: "turn-on" })}
              disabled={busy}
            >
              Use the suggestion {identity.suggestion.address}
            </Button>
          )}
        </div>
      )}

      {message &&
        (message.tone === "error" ? (
          <FormError>{message.text}</FormError>
        ) : (
          <p className="text-sm text-muted-foreground">{message.text}</p>
        ))}
    </div>
  );
}
