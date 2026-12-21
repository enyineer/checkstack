import React from "react";
import { Inbox } from "lucide-react";
import { Card, CardContent } from "./Card";
import { cn } from "../utils";
import { CreateActionOwnerContext } from "./createActionOwner";
import { useFindabilityPageEvent } from "@checkstack/frontend-api";
import {
  DEFAULT_STATE_FOOTPRINT,
  stateFootprintClass,
  type StateFootprint,
} from "./stateFootprint";

/**
 * The empty-state pattern: every empty list answers three questions and offers
 * ONE next step.
 *
 * 1. WHAT is this? `description` - one sentence on what the thing is ("Teams
 *    own systems and decide who can change them").
 * 2. WHY is it empty? `title` ("No teams yet") and, when it is not obvious,
 *    `reason` ("Nothing is set up yet" vs "No result matches these filters").
 *    A fresh instance must NEVER read as healthy: say nothing is set up, not
 *    "No checks failing".
 * 3. WHAT NEXT? `actions` - exactly one filled primary button (more only as
 *    secondary/ghost). Mark it `ownsCreateAction` when it is the page's
 *    "Create X" so the header does not repeat it.
 *
 * It always shows an icon (an inbox by default; `icon={null}` opts out) and is
 * mounted FLUSH in the page. Inside an existing card pass `embedded` so there
 * is no second border. Hide search and filter rows while the list is truly
 * empty: they filter nothing.
 */
interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  /** WHY it is empty, as a headline: "No teams yet". */
  title: string;
  /** WHAT the thing is, in one sentence. */
  description?: React.ReactNode;
  /**
   * Optional extra line on why it is empty ("Nothing is set up yet.",
   * "No log lines match these filters."), shown under the description.
   */
  reason?: React.ReactNode;
  /** Defaults to an inbox glyph; pass `null` for none. */
  icon?: React.ReactNode | null;
  /**
   * Mount inside an existing card or section: drops the card's own border and
   * background (a dashed box in a bordered card reads as a double border).
   */
  embedded?: boolean;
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
  reason,
  icon = <Inbox className="size-8" aria-hidden="true" />,
  embedded = false,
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
      className={cn(
        embedded
          ? "border-0 bg-transparent shadow-none"
          : "border-dashed bg-surface-inset",
        className,
      )}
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
        {reason && (
          <div className="text-sm text-muted-foreground mt-1 max-w-prose">
            {reason}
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
          <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            {actions}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
