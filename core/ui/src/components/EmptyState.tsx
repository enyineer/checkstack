import React from "react";
import { Card, CardContent } from "./Card";
import { cn } from "../utils";
import { CreateActionOwnerContext } from "./createActionOwner";
import { useFindabilityPageEvent } from "@checkstack/frontend-api";
import {
  DEFAULT_STATE_FOOTPRINT,
  stateFootprintClass,
  type StateFootprint,
} from "./stateFootprint";

interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  /**
   * Optional ordered onboarding steps. When supplied, the empty state
   * renders as a "coaching" card explaining how the user gets started.
   * Each step is shown with a numbered chip.
   */
  steps?: React.ReactNode[];
  /**
   * Optional action area (typically a primary CTA button) shown beneath
   * the description / steps. Use this for "Create your first X" buttons.
   */
  actions?: React.ReactNode;
  /**
   * This empty state carries the page's "Create X" call to action: the
   * enclosing `PageLayout` hides its header `createAction` while this is
   * mounted, so the action is offered once. Set it when `actions` contains
   * the same create action the header has. {@link ListEmptyState} sets it
   * for you whenever it has `actions`.
   */
  ownsCreateAction?: boolean;
  /**
   * Vertical footprint for the simple (non-coaching) layout. Defaults to
   * `panel` so it matches {@link ErrorState} and the `panel`/`chart` Skeleton
   * variants - swapping loading/empty/error causes no layout shift. Ignored in
   * the coaching layout (steps/actions size the card naturally).
   */
  footprint?: StateFootprint;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  icon,
  steps,
  actions,
  ownsCreateAction = false,
  footprint = DEFAULT_STATE_FOOTPRINT,
  className,
  ...props
}) => {
  const owner = React.useContext(CreateActionOwnerContext);
  const claims = ownsCreateAction && !!actions;
  // Layout effect: the header action is gone before the first paint, so the
  // two never show together, not even for a frame.
  React.useLayoutEffect(
    () => (claims ? owner?.claim() : undefined),
    [claims, owner],
  );
  const isCoaching = (steps && steps.length > 0) || !!actions;
  // A dead end only if the user then leaves quickly (findability telemetry,
  // admin opt-in; a no-op while it is off).
  useFindabilityPageEvent("page.emptyState");

  return (
    <Card
      className={cn("border-dashed bg-surface-inset", className)}
      {...props}
    >
      <CardContent
        className={cn(
          "flex flex-col items-center text-center",
          isCoaching
            ? "py-10"
            : cn("py-12 justify-center", stateFootprintClass(footprint)),
        )}
      >
        {icon && <div className="text-muted-foreground/40 mb-4">{icon}</div>}
        <p className="text-foreground font-medium">{title}</p>
        {description && (
          <div className="text-sm text-muted-foreground mt-1 max-w-prose">
            {description}
          </div>
        )}
        {steps && steps.length > 0 && (
          <ol className="mt-6 flex flex-col gap-3 text-left max-w-md w-full">
            {steps.map((step, index) => (
              <li
                key={index}
                className="flex items-start gap-3 text-sm text-foreground"
              >
                <span
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-surface-inset text-foreground text-xs font-semibold"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span className="text-muted-foreground">{step}</span>
              </li>
            ))}
          </ol>
        )}
        {actions && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {actions}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
