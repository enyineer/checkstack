import * as React from "react";
import { cn } from "../utils";

export interface HoverFlyoutProps {
  /** Accessible name of the flyout menu. */
  ariaLabel: string;
  /** The always-visible entry (a rail link or button). */
  trigger: React.ReactNode;
  /** Optional heading drawn at the top of the flyout. */
  heading?: React.ReactNode;
  /** Extra classes for the flyout panel (e.g. `max-h-[70dvh] overflow-y-auto`). */
  menuClassName?: string;
  /** The flyout's links. With none, only the trigger renders. */
  children?: React.ReactNode;
}

/**
 * A trigger with a side flyout that opens on hover or keyboard focus (the
 * navigation rail's submenus).
 *
 * A pure-CSS flyout (`group-hover` / `group-focus-within`) can never close
 * after a click: the pointer still hovers it and focus stays on the clicked
 * link. So following a link inside (or Escape) dismisses the flyout and blurs the link,
 * and it opens again only after the pointer leaves, so the next hover or Tab
 * works as before. Use this instead of hand-writing the CSS pattern.
 */
export function HoverFlyout({
  ariaLabel,
  trigger,
  heading,
  menuClassName,
  children,
}: HoverFlyoutProps): React.ReactElement {
  const [dismissed, setDismissed] = React.useState(false);
  const hasFlyout = React.Children.toArray(children).length > 0;

  const dismiss = () => {
    setDismissed(true);
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  };

  return (
    <div
      className="group relative"
      data-flyout={dismissed ? "dismissed" : "ready"}
      onKeyDown={
        hasFlyout
          ? (event) => {
              if (event.key === "Escape") dismiss();
            }
          : undefined
      }
      onPointerLeave={() => setDismissed(false)}
    >
      {trigger}
      {hasFlyout && (
        // The outer box spans the gap to the panel (`pl-1`, transparent), so
        // the pointer never leaves the hover area on its way across; a margin
        // here closed the flyout whenever the pointer crossed it.
        <div
          data-flyout-bridge=""
          className={cn(
            "absolute left-full top-0 z-50 hidden pl-1",
            !dismissed && "group-focus-within:block group-hover:block",
          )}
        >
          {/* clickable-ok: delegated handler that closes the flyout after a link inside it is followed; the links are the controls */}
          <div
            role="menu"
            aria-label={ariaLabel}
            onClick={(event) => {
              // Following a link closes the flyout; an inline action (a remove
              // button beside a link) keeps it open.
              if (
                event.target instanceof Element &&
                event.target.closest("a[href]")
              ) {
                dismiss();
              }
            }}
            className={cn(
              "flex min-w-[200px] flex-col gap-0.5 rounded-lg border border-border bg-surface p-1.5 shadow-float",
              menuClassName,
            )}
          >
            {heading && (
              <div className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">
                {heading}
              </div>
            )}
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
