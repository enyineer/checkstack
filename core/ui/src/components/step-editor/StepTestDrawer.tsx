import React from "react";
import { FlaskConical } from "lucide-react";
import { cn } from "../../utils";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../Sheet";
import { useMediaQuery } from "./useMediaQuery";

/** `(min-width: 768px)`: Tailwind's `md`, where the drawer slides in from the right. */
const SIDE_DRAWER_QUERY = "(min-width: 768px)";

export interface StepTestDrawerProps {
  /** Heading, e.g. "Test this step" or the step's title. */
  title: string;
  /** One line under the heading (what the test does). */
  description?: string;
  /**
   * `inline` (default): a bordered box in the flow of the step's own editor.
   * `drawer`: a sheet that slides in from the right (a bottom sheet on a
   * phone), opened from a step badge. Needs `open` and `onOpenChange`.
   */
  variant?: "inline" | "drawer";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Right of the heading: the step's `StepBadge`. */
  status?: React.ReactNode;
  /**
   * What the test needs from the user (fake data, the run-up-to-here choice).
   * The host owns inputs and the RPC; the drawer only lays them out.
   */
  inputs?: React.ReactNode;
  /** The run buttons. */
  actions?: React.ReactNode;
  /** The result of the last test: a `ResultViewer`, a trace, a screenshot. */
  result?: React.ReactNode;
  testId?: string;
  className?: string;
}

/**
 * The shell of a step's test UI. It lays out the heading, the status badge,
 * the inputs, the run buttons and the result, in this order, and knows
 * nothing about what is tested: the automation editor tests one action with
 * fake data, a health-check editor runs a flow up to a step and shows each
 * step's trace. Used `inline` it sits in the step's editor panel; used as a
 * `drawer` it opens from the step's badge.
 */
export const StepTestDrawer: React.FC<StepTestDrawerProps> = ({
  title,
  description,
  variant = "inline",
  open = false,
  onOpenChange,
  status,
  inputs,
  actions,
  result,
  testId = "step-test",
  className,
}) => {
  const sideDrawer = useMediaQuery({ query: SIDE_DRAWER_QUERY });
  const body = (
    <>
      {inputs}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      {result && <div data-testid={`${testId}-result`}>{result}</div>}
    </>
  );

  if (variant === "drawer") {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side={sideDrawer ? "right" : "bottom"}
          size="lg"
          data-testid={testId}
        >
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2 pr-8">
              <FlaskConical className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{title}</span>
              {status}
            </SheetTitle>
            {description && <SheetDescription>{description}</SheetDescription>}
          </SheetHeader>
          <SheetBody className="space-y-3">{body}</SheetBody>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <section
      data-testid={testId}
      aria-label={title}
      className={cn("space-y-2 rounded border border-border bg-surface p-3", className)}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {status}
      </div>
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
      {body}
    </section>
  );
};
