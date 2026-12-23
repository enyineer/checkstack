import { useEffect, useRef } from "react";
import { ArrowRight, Check, Crosshair } from "lucide-react";
import { Button, Panel, cn, touchTargetHeight } from "@checkstack/ui";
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
  onShow,
  onOpen,
  onAction,
}: {
  step: StepViewData;
  index: number;
  active: boolean;
  onSelect: () => void;
  /** "Show me where": select the step and ring (reveal) its anchor. */
  onShow: () => void;
  onOpen: () => void;
  onAction: () => void;
}): React.ReactElement {
  // The explanation can sit below the fold of a short dock: bring it into view.
  const missingRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (step.anchorMissing) {
      missingRef.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [step.anchorMissing]);
  return (
    <Panel
      as="li"
      className={cn(active && "border-link")}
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
          <Button
            variant="ghost"
            size="inline"
            onClick={onSelect}
            aria-expanded={active}
            className={cn(
              "flex w-full justify-start text-left text-sm font-semibold hover:bg-transparent",
              touchTargetHeight,
            )}
          >
            {step.title}
            {step.done && <span className="sr-only"> (done)</span>}
          </Button>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {step.text}
          </p>
          {(step.canOpen || step.hasAnchor || step.action) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {step.hasAnchor && (
                <Button size="sm" variant="secondary" onClick={onShow}>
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
          {step.anchorMissing && (
            <p
              ref={missingRef}
              role="status"
              data-testid="tour-anchor-missing"
              className="mt-3 rounded border border-border bg-surface-inset px-2 py-1.5 text-sm text-foreground"
            >
              This is on another page.
              {step.canOpen && " Open it to see it there."}
            </p>
          )}
        </div>
      </div>
    </Panel>
  );
}
