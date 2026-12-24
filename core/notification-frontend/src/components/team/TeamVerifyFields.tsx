import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import {
  Button,
  Input,
  Label,
  FormError,
} from "@checkstack/ui";
import {
  resendLabel,
  resendRemainingSeconds,
  TEAM_CHANNEL_CODE_ANCHOR,
} from "./teamChannelSetup.logic";

/** What the last code attempt left behind, for the Verify section to show. */
export interface TeamChannelChallenge {
  /** Present when a code is on its way and can be typed back. */
  challengeId?: string;
  /** Plain-language outcome of the send. */
  note?: string;
  /** The send worked (false: rate limited or not delivered). */
  ok: boolean;
}

/** `Date.now()` that ticks every second while `active` (a running cooldown). */
function useNow({ active }: { active: boolean }): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/**
 * The Verify section's content: the code to type back, and sending it again
 * after a cooldown. The save bar sends the first code and confirms it, so no
 * button is there twice. A confirmed channel just says so.
 */
export function TeamVerifyFields({
  channelName,
  verified,
  challenge,
  code,
  onCodeChange,
  codeError,
  resendAt,
  busy,
  onSend,
  onConfirm,
}: {
  channelName: string;
  verified: boolean;
  challenge: TeamChannelChallenge | undefined;
  code: string;
  onCodeChange: (code: string) => void;
  codeError: string | undefined;
  /** Epoch ms from which "Send again" works. */
  resendAt: number | undefined;
  busy: boolean;
  onSend: () => void;
  onConfirm: () => void;
}) {
  const waiting = resendAt !== undefined && resendAt > Date.now();
  const now = useNow({ active: waiting });
  const remaining = resendRemainingSeconds({ now, availableAt: resendAt });

  if (verified) {
    return (
      <p className="text-sm text-muted-foreground">
        Confirmed. {channelName || "The channel"} receives the team&apos;s alerts.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {challenge === undefined && (
        <p className="text-sm text-muted-foreground">No code was sent yet.</p>
      )}
      {challenge?.note &&
        (challenge.ok ? (
          <p className="text-sm text-muted-foreground">{challenge.note}</p>
        ) : (
          <FormError>{challenge.note}</FormError>
        ))}
      {challenge?.challengeId && (
        <form noValidate
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && code.trim() !== "") onConfirm();
          }}
        >
          <Label htmlFor={TEAM_CHANNEL_CODE_ANCHOR}>Code</Label>
          <Input
            id={TEAM_CHANNEL_CODE_ANCHOR}
            value={code}
            onChange={(event) => onCodeChange(event.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6-digit code"
            className="w-40"
          />
        </form>
      )}
      <FormError className="text-xs">{codeError}</FormError>
      {challenge?.challengeId && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy || remaining > 0}
          onClick={onSend}
        >
          <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          {resendLabel({ remainingSeconds: remaining })}
        </Button>
      )}
    </div>
  );
}
