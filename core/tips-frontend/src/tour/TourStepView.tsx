import { ArrowRight, Check, Crosshair } from "lucide-react";
import { Button, cn, focusRing } from "@checkstack/ui";
import type { StepViewData } from "./view-types";

/**
 * One step: the text in the user's words, where it lives ("Show me where"
 * rings the real element, "Open it" goes to the page) and, when the person may
 * do it, one action to try right now.
 */
export function TourStepView({
  step,
  index,
  active,
  onSelect,
  onOpen,
  onAction,
}: {
  step: StepViewData;
  index: number;
  active: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onAction: () => void;
}): React.ReactElement {
  return (
    <li
      className={cn(
        "rounded-md border bg-card p-3",
        active ? "border-link" : "border-border",
      )}
      aria-current={active ? "step" : undefined}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={cn(
            "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded border font-mono text-xs font-semibold",
            step.done
              ? "border-status-up text-status-up-text"
              : "border-border-strong text-foreground",
          )}
        >
          {step.done ? <Check className="size-3.5" /> : index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onSelect}
            aria-expanded={active}
            className={cn(
              "w-full rounded text-left text-sm font-semibold text-foreground",
              focusRing,
            )}
          >
            {step.title}
            {step.done && <span className="sr-only"> (done)</span>}
          </button>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {step.text}
          </p>
          {(step.canOpen || step.hasAnchor || step.action) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {step.hasAnchor && (
                <Button size="sm" variant="secondary" onClick={onSelect}>
                  <Crosshair className="size-3.5" aria-hidden />
                  Show me where
                </Button>
              )}
              {step.canOpen && (
                <Button size="sm" variant="secondary" onClick={onOpen}>
                  Open it
                  <ArrowRight className="size-3.5" aria-hidden />
                </Button>
              )}
              {step.action && (
                <Button size="sm" variant="primary" onClick={onAction}>
                  {step.action.label}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
