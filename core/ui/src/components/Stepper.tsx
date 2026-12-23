import React, { useCallback, useState } from "react";
import { Check } from "lucide-react";
import { cn, focusRing, touchTarget } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import {
  clampStepIndex,
  getStepStatus,
  isConnectorComplete,
  isStepSelectable,
  type StepStatus,
} from "./Stepper.logic";

export interface StepperStep {
  id: string;
  title: string;
  description?: string;
  optional?: boolean;
}

export interface StepperProps {
  steps: StepperStep[];
  /** Zero-based index of the current step. */
  activeStep: number;
  /** Optional: clicking an already-completed step navigates back to it. */
  onActiveStepChange?: (index: number) => void;
  className?: string;
}

// Indicator chip shared by every status: a 32px square that holds either a step
// number or - once completed - a check. Colour comes from the per-status class.
const indicatorBase =
  "flex size-8 shrink-0 items-center justify-center rounded-md border text-sm font-medium numeric";

const indicatorStatusClass: Record<StepStatus, string> = {
  completed: "border-primary bg-primary text-primary-foreground",
  current: "border-link bg-card text-foreground",
  upcoming: "border-border bg-card text-muted-foreground",
};

// Status is colour only - the weight (font-medium, on the title span) is the
// same for every status, so a long title never re-wraps (and the stepper never
// changes height) as the active step moves. See selection-stable-size.test.tsx.
const titleStatusClass: Record<StepStatus, string> = {
  completed: "text-foreground",
  current: "text-foreground",
  upcoming: "text-muted-foreground",
};

/**
 * Presentational horizontal stepper indicator. Completed steps show a check,
 * the active step is highlighted, and future steps are muted. Completed steps
 * become buttons when `onActiveStepChange` is supplied so users can navigate BACK;
 * current/upcoming steps are never clickable.
 *
 * Respects `usePerformance().isLowPower`: all colour transitions are gated, so
 * low-power devices jump straight to the target state.
 */
export function Stepper({
  steps,
  activeStep,
  onActiveStepChange,
  className,
}: StepperProps): React.JSX.Element {
  const { isLowPower } = usePerformance();
  const hasSelectHandler = Boolean(onActiveStepChange);
  const lastIndex = steps.length - 1;

  const connectorClass = (filled: boolean, hidden: boolean) =>
    cn(
      "h-px flex-1",
      // Edge connectors stay in the layout (keeping each indicator centred in
      // its equal-width column) but are visually hidden.
      hidden ? "invisible" : filled ? "bg-primary" : "bg-border",
      !isLowPower && !hidden && "transition-colors duration-300",
    );

  return (
    <nav aria-label="Progress" data-nav-ok="progress steps, not a navigation column" className={cn("w-full", className)}>
      <ol className="flex w-full items-start">
        {steps.map((step, index) => {
          const status = getStepStatus({ index, activeStep });
          const selectable = isStepSelectable({
            index,
            activeStep,
            hasSelectHandler,
          });
          const isFirst = index === 0;
          const isLast = index === lastIndex;
          const leftFilled = isConnectorComplete({
            fromIndex: index - 1,
            activeStep,
          });
          const rightFilled = isConnectorComplete({ fromIndex: index, activeStep });

          const indicatorContent =
            status === "completed" ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              index + 1
            );

          const indicator = selectable ? (
            <button
              type="button"
              onClick={() => onActiveStepChange?.(index)}
              aria-label={`Go to step ${index + 1}: ${step.title}`}
              className={cn(
                indicatorBase,
                // Every step, so the row stays on one line.
                touchTarget,
                indicatorStatusClass[status],
                "cursor-pointer hover:bg-hover",
                focusRing,
                !isLowPower && "transition-colors duration-200",
              )}
            >
              {indicatorContent}
            </button>
          ) : (
            <span
              className={cn(
                indicatorBase,
                // Every step, so the row stays on one line.
                touchTarget,
                indicatorStatusClass[status],
                !isLowPower && "transition-colors duration-200",
              )}
            >
              {indicatorContent}
            </span>
          );

          return (
            <li
              key={step.id}
              className="relative flex min-w-0 flex-1 flex-col items-center"
              aria-current={status === "current" ? "step" : undefined}
            >
              <div className="flex w-full items-center">
                <span
                  aria-hidden="true"
                  className={connectorClass(leftFilled, isFirst)}
                />
                {indicator}
                <span
                  aria-hidden="true"
                  className={connectorClass(rightFilled, isLast)}
                />
              </div>
              <div className="mt-2 flex w-full min-w-0 flex-col items-center gap-0.5 px-1 text-center sm:px-2">
                <span className={cn("text-xs font-medium hyphens-auto [overflow-wrap:anywhere] sm:text-sm", titleStatusClass[status])}>
                  {step.title}
                </span>
                {step.optional && (
                  <span className="text-xs text-muted-foreground">Optional</span>
                )}
                {step.description && (
                  <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {step.description}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface UseStepperResult {
  activeStep: number;
  isFirst: boolean;
  isLast: boolean;
  next: () => void;
  back: () => void;
  goTo: (index: number) => void;
  reset: () => void;
}

/**
 * Small controlled-index helper for wizard flows. Keeps the active step inside
 * `[0, count - 1]` for every transition - `next`/`back`/`goTo` clamp, so callers
 * never have to guard the bounds themselves.
 */
export function useStepper({
  count,
  initial = 0,
}: {
  count: number;
  initial?: number;
}): UseStepperResult {
  const [activeStep, setActiveStep] = useState(() =>
    clampStepIndex({ index: initial, count }),
  );

  const goTo = useCallback(
    (index: number) => {
      setActiveStep(clampStepIndex({ index, count }));
    },
    [count],
  );

  const next = useCallback(() => {
    setActiveStep((current) => clampStepIndex({ index: current + 1, count }));
  }, [count]);

  const back = useCallback(() => {
    setActiveStep((current) => clampStepIndex({ index: current - 1, count }));
  }, [count]);

  const reset = useCallback(() => {
    setActiveStep(clampStepIndex({ index: initial, count }));
  }, [count, initial]);

  return {
    activeStep,
    isFirst: activeStep <= 0,
    isLast: activeStep >= count - 1,
    next,
    back,
    goTo,
    reset,
  };
}
