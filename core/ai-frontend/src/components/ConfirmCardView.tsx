import { useState } from "react";
import { Button, cn, StatusPill } from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { AiApi } from "@checkstack/ai-common";
import { extractErrorMessage } from "@checkstack/common";
import { ShieldExclamationPoint, Check, X } from "lucide-react";
import type { ConfirmCard } from "../lib/stream-parser";
import { ProposalPreview } from "./ProposalPreview";
import {
  toolCardToneStyles,
  toolCardShell,
  toolCardPill,
} from "./tool-card-styles";

/**
 * Renders a CONFIRM CARD for a mutate/destructive tool the model proposed. The
 * model never silently mutates: nothing happens until the operator clicks
 * Apply, which consumes the single-use proposal token via `applyTool`.
 *
 * After the operator applies OR declines, `onDecision` is fired so the page can
 * stream the model's acknowledgment of the outcome (the conversation continues
 * instead of dead-ending on "waiting for your confirmation").
 */
export function ConfirmCardView({
  card,
  toolTitle,
  onDecision,
}: {
  card: ConfirmCard;
  /** The plugin-supplied title of the tool (never its id). */
  toolTitle: string;
  onDecision?: (decision: {
    token: string;
    decision: "apply" | "decline";
  }) => void;
}) {
  const ai = usePluginClient(AiApi);
  const [state, setState] = useState<"pending" | "applied" | "declined">(
    "pending",
  );
  const [error, setError] = useState<string | undefined>();

  const applyMutation = ai.applyTool.useMutation({
    onSuccess: () => {
      setState("applied");
      // Apply committed server-side; now have the model acknowledge it.
      onDecision?.({ token: card.token, decision: "apply" });
    },
    onError: (error_: unknown) =>
      setError(extractErrorMessage(error_, "Apply failed")),
  });

  const onDecline = () => {
    setState("declined");
    onDecision?.({ token: card.token, decision: "decline" });
  };

  const destructive = card.effect === "destructive";
  // A destructive proposal reads as "down" (a removal); a mutate/create
  // proposal reads as "warn" (a proposed-but-not-yet-applied change). Status is
  // encoded by accent-stripe position + hue + the pill, not by border alone.
  const tone = destructive ? "down" : "warn";
  const styles = toolCardToneStyles[tone];

  return (
    <div className={toolCardShell}>
      {/* Status accent stripe: status by position + hue, not color alone. */}
      <span
        className={cn("absolute inset-y-0 left-0 w-1", styles.accent)}
        aria-hidden
      />
      <div className="space-y-3 pl-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            <ShieldExclamationPoint className={cn("mt-0.5 h-4 w-4 shrink-0", styles.text)} />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                {card.summary}
              </p>
              <p
                className="mt-0.5 truncate text-xs text-muted-foreground"
                title={card.toolName}
              >
                {toolTitle}
              </p>
            </div>
          </div>
          <StatusPill status={tone === "down" ? "down" : "degraded"}>{card.effect}</StatusPill>
        </div>

        {/* For an update the before -> after diff (what changes); otherwise
            readable rows of what will be created. Raw JSON only behind "Raw". */}
        <ProposalPreview
          heading="Preview"
          details={card.details}
          diff={card.diff}
          raw={card.payload}
        />

        {error ? <p className="text-xs text-status-down-text">{error}</p> : null}
        {state === "pending" ? (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={destructive ? "destructive" : "primary"}
              disabled={applyMutation.isPending}
              onClick={() => applyMutation.mutate({ token: card.token })}
            >
              <Check className="w-3.5 h-3.5 mr-1" />
              {applyMutation.isPending ? "Applying..." : "Apply"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={applyMutation.isPending}
              onClick={onDecline}
            >
              <X className="w-3.5 h-3.5 mr-1" />
              Decline
            </Button>
          </div>
        ) : (
          <span
            className={cn(
              toolCardPill,
              state === "applied"
                ? toolCardToneStyles.ok.text
                : "bg-surface-inset text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "size-1.5 rounded-sm",
                state === "applied"
                  ? toolCardToneStyles.ok.dot
                  : "bg-muted-foreground",
              )}
              aria-hidden
            />
            {state === "applied" ? "Applied." : "Declined."}
          </span>
        )}
      </div>
    </div>
  );
}
