import { cn, StatusBadge } from "@checkstack/ui";
import { CheckCircle2 } from "lucide-react";
import type { AppliedCard } from "../lib/stream-parser";
import { ProposalPreview } from "./ProposalPreview";
import { toolCardToneStyles, toolCardShell } from "./tool-card-styles";

/**
 * Read-only card for a change the assistant AUTO-APPLIED (auto mode). The change
 * already took effect, so there are no Apply/Decline buttons - this exists so the
 * operator ALWAYS sees what was changed or created, even when no confirmation was
 * required. For an update it shows what changed; for a create it shows
 * readable rows of what was applied (raw JSON only behind "Raw").
 *
 * Mirrors ConfirmCardView's shell so the two read as a matched pair, but carries
 * the "ok" tone (a completed, successful change) instead of a pending one.
 */
export function AppliedCardView({
  card,
  toolTitle,
}: {
  card: AppliedCard;
  /** The plugin-supplied title of the tool (never its id). */
  toolTitle: string;
}) {
  const hasChanges = card.changes !== undefined && card.changes.length > 0;
  const styles = toolCardToneStyles.ok;
  return (
    <div className={toolCardShell}>
      {/* Status accent stripe: a completed change, encoded by position + hue. */}
      <span
        className={cn("absolute inset-y-0 left-0 w-1", styles.accent)}
        aria-hidden
      />
      <div className="space-y-3 pl-2">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 items-start gap-2">
            <CheckCircle2 className={cn("mt-0.5 h-4 w-4 shrink-0", styles.text)} />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                {card.summary}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{toolTitle}</p>
            </div>
          </div>
          <StatusBadge status="up" size="sm" label="Applied" />
        </div>

        <ProposalPreview
          heading={hasChanges ? "Changes" : "Result"}
          details={card.details}
          changes={card.changes}
          raw={card.result}
        />
      </div>
    </div>
  );
}
