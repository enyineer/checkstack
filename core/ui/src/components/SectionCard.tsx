import React from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import type { StatusOrNeutral } from "@checkstack/common";
import { cn, focusRing, touchTarget, touchTargetHeight, linkClass } from "../utils";
import { Button } from "./Button";
import { QueryErrorState, type QueryErrorStateProps } from "./QueryErrorState";
import { Skeleton } from "./Skeleton";
import { Subheading } from "./Subheading";
import { useDisclosure } from "./Disclosure";
import { usePerformance } from "./PerformanceProvider";
import { StatusGlyph } from "./status/StatusGlyph";
import { formatNumber } from "../formatting";

/**
 * The shared frame of every section on Home (and any dashboard-like page that
 * stacks sections): ONE header pattern, ONE row pattern, ONE action style, so
 * sections contributed by different plugins read as one page.
 *
 * Frame rules (the single source of truth, keep stories and docs in step):
 *  - Opaque `bg-card` surface with a 1px border (never inherits the page).
 *  - Header: the title (`text-sm font-semibold`, the same size
 *    in every section), an optional status/count badge, an optional one-line
 *    muted meta, and ONE right-aligned action slot. It wraps cleanly: on a
 *    phone the action drops under the title instead of overflowing.
 *  - Body: no padding of its own; blocks, rows and messages pad themselves so
 *    a list can run edge to edge with hairline dividers.
 *  - A row is {@link SectionCardRow}; a sub-heading is
 *    {@link SectionCardSubheading}; an empty or failed part is one
 *    {@link SectionCardMessage} line, a failed one the {@link SectionCardError}.
 *  - Loading is {@link SectionCardSkeleton}, built from the same header and
 *    the same row height, so the data arriving moves nothing.
 *
 * `data-section-frame` marks every frame so a guard can prove a section
 * renders through it.
 */

/** Height of one list row (and of a skeleton row): the two can never differ. */
export const SECTION_ROW_HEIGHT_CLASS = "min-h-10";

/** The header's classes, shared by the frame and its skeleton. */
const HEADER_CLASSES =
  "flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2";

export type SectionCardVariant = "card" | "group";

export interface SectionCardProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
  /** The section's name. One size and weight everywhere. */
  title: string;
  /** Heading level of the title (default 2; a section nested in another uses 3). */
  headingLevel?: 2 | 3;
  /** One muted line after the title ("Showing all systems (4)"). Truncates. */
  meta?: React.ReactNode;
  /** A count or status badge next to the title. */
  badge?: React.ReactNode;
  /** The ONE action of the header (a {@link SectionCardAction} or a button group). */
  action?: React.ReactNode;
  /** Footer actions ({@link SectionFooterRow} content), under the body. */
  footer?: React.ReactNode;
  /**
   * `card` (default): the opaque bordered frame. `group`: the SAME header over
   * a body that is not boxed, for a section whose content brings its own
   * frames (a pinned dashboard of widgets), so boxes never nest in boxes.
   * Folded, it has no body, so it draws the same frame as every other card.
   */
  variant?: SectionCardVariant;
  /** Keep the title for assistive technology only (a frame whose content says it). */
  hideTitle?: boolean;
  /**
   * Make the section FOLDABLE: the title becomes the one button that folds
   * and unfolds the body (a chevron, a real `aria-expanded` and
   * `aria-controls`; focus stays on the button). While folded the frame is
   * just its header: the `summary` replaces `meta`, and the `action`, body and
   * footer are gone. Never use it for a section that cannot be folded back.
   */
  collapsible?: boolean;
  /** Controlled fold state (with `collapsible`). Omit to let the card own it. */
  collapsed?: boolean;
  /** Initial fold state when uncontrolled. */
  defaultCollapsed?: boolean;
  /** Called with the NEXT fold state on every toggle. */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** What the folded section would say, in a few words ("1 SLO at risk"). */
  summary?: React.ReactNode;
}

const headerClasses = ({ variant }: { variant: SectionCardVariant }): string =>
  cn(HEADER_CLASSES, variant === "card" ? "border-b border-border" : "border-b border-border px-1");

/**
 * The frame. Renders a labeled `<section>`; see the file comment for the
 * pattern.
 */
export const SectionCard: React.FC<SectionCardProps> = ({
  title,
  headingLevel = 2,
  meta,
  badge,
  action,
  footer,
  variant = "card",
  hideTitle = false,
  collapsible = false,
  collapsed,
  defaultCollapsed = false,
  onCollapsedChange,
  summary,
  className,
  children,
  ...rest
}) => {
  const titleId = React.useId();
  const { isLowPower } = usePerformance();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const disclosure = useDisclosure({
    open: collapsed === undefined ? undefined : !collapsed,
    defaultOpen: !defaultCollapsed,
    onOpenChange: (open) => onCollapsedChange?.(!open),
  });
  const folded = collapsible && !disclosure.open;
  const framed = variant === "card" || folded;
  const titleText = (
    <>
      {collapsible && (
        <ChevronRight
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground",
            !isLowPower && "transition-transform",
            !folded && "rotate-90",
          )}
        />
      )}
      {title}
    </>
  );
  return (
    <section
      aria-labelledby={titleId}
      data-section-frame={variant}
      data-collapsed={collapsible ? String(folded) : undefined}
      {...rest}
      className={cn(
        "min-w-0",
        framed &&
          "overflow-hidden rounded-lg border border-border bg-card text-card-foreground",
        className,
      )}
    >
      {hideTitle ? (
        <Heading id={titleId} className="sr-only">
          {title}
        </Heading>
      ) : (
        <header
          className={cn(
            headerClasses({ variant: framed ? "card" : "group" }),
            folded && "border-b-0",
          )}
        >
          <div className="flex min-w-0 flex-[1_1_auto] items-center gap-2">
            <Heading
              id={titleId}
              className="shrink-0 text-sm font-semibold leading-5 text-foreground"
            >
              {collapsible ? (
                <button
                  {...disclosure.triggerProps}
                  className={cn(
                    "-mx-1 inline-flex items-center gap-1.5 rounded-sm px-1 py-1 text-left font-semibold",
                    focusRing,
                    touchTargetHeight,
                  )}
                >
                  {titleText}
                </button>
              ) : (
                title
              )}
            </Heading>
            {badge}
            {(folded ? (summary ?? meta) : meta) && (
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {folded ? (summary ?? meta) : meta}
              </span>
            )}
          </div>
          {action && !folded && (
            <div className="ml-auto flex shrink-0 items-center gap-1">{action}</div>
          )}
        </header>
      )}
      <div
        {...(collapsible ? disclosure.panelProps : {})}
        className={cn(
          variant === "card" && "divide-y divide-border",
          variant === "group" && "space-y-4 pt-3",
        )}
      >
        {folded ? null : children}
      </div>
      {footer && !folded && (
        <footer
          className={cn(
            "px-4 py-2",
            variant === "card" ? "border-t border-border" : "px-1",
          )}
        >
          <SectionFooterRow>{footer}</SectionFooterRow>
        </footer>
      )}
    </section>
  );
};

/** A padded part of the body, optionally under a {@link SectionCardSubheading}. */
export const SectionCardBlock: React.FC<{
  /** The sub-heading ("Recurring"). */
  heading?: React.ReactNode;
  /** A number after the sub-heading. */
  count?: number;
  children: React.ReactNode;
  className?: string;
}> = ({ heading, count, children, className }) => (
  <div className={className}>
    {heading !== undefined && (
      <SectionCardSubheading count={count}>{heading}</SectionCardSubheading>
    )}
    {children}
  </div>
);

/** The sub-heading inside a section ("Recurring", "New 2"): small, muted. */
export const SectionCardSubheading: React.FC<{
  children: React.ReactNode;
  count?: number;
  className?: string;
}> = ({ children, count, className }) => (
  <Subheading
    variant="label"
    count={count}
    className={cn("px-4 pb-0.5 pt-2.5", className)}
  >
    {children}
  </Subheading>
);

/** A list of {@link SectionCardRow}s with hairline dividers. */
export const SectionCardList: React.FC<
  React.HTMLAttributes<HTMLUListElement>
> = ({ className, ...props }) => (
  <ul className={cn("divide-y divide-border/60", className)} {...props} />
);

export interface SectionCardRowProps {
  /** The row's main text. Truncates with an ellipsis. */
  title: React.ReactNode;
  /** A second muted run of text after the title. Truncates. */
  secondary?: React.ReactNode;
  /** Right-aligned meta (a time, a percentage). Never wraps. */
  trailing?: React.ReactNode;
  /** A status dot before the title. */
  status?: StatusOrNeutral;
  /** Leading content (a check mark, an icon) in place of the status dot. */
  leading?: React.ReactNode;
  /** Make the whole row a link. */
  to?: string;
  /** Make the whole row a button. */
  onClick?: () => void;
  /** Controls after the row (compact icon buttons); outside the link. */
  actions?: React.ReactNode;
  /** Indent the row under the row above it (a detail of that row). */
  inset?: boolean;
  /** Accessible name of the link or button, when the visible text is not enough. */
  ariaLabel?: string;
  className?: string;
}

const ROW_CLASSES = cn(
  "flex min-w-0 flex-1 items-center gap-3 px-4 py-2 text-sm text-foreground",
  SECTION_ROW_HEIGHT_CLASS,
);
const INSET_CLASSES = "pl-11";

/**
 * The ONE list row of a section: [status or leading] title secondary
 * ... trailing, then optional actions. Interactive when given `to` or
 * `onClick`.
 */
export const SectionCardRow: React.FC<SectionCardRowProps> = ({
  title,
  secondary,
  trailing,
  status,
  leading,
  to,
  onClick,
  actions,
  inset = false,
  className,
  ariaLabel,
}) => {
  const content = (
    <>
      {leading ??
        (status === undefined ? null : (
          <span className="flex size-4 shrink-0 items-center justify-center">
            {status === "neutral" ? (
              <span aria-hidden className="size-2 bg-muted-foreground" />
            ) : (
              <StatusGlyph status={status} size={10} />
            )}
          </span>
        ))}
      {/* One line from sm; on a phone a long title wraps instead of ending in an ellipsis. */}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] sm:truncate sm:[overflow-wrap:normal]">
        <span className="font-medium">{title}</span>
        {secondary !== undefined && secondary !== null && (
          <span className="ml-2 text-muted-foreground">{secondary}</span>
        )}
      </span>
      {trailing !== undefined && trailing !== null && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {trailing}
        </span>
      )}
      {to && (
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60" />
      )}
    </>
  );
  const interactive = cn(
    "hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    touchTargetHeight,
  );
  return (
    <li className={cn("flex min-w-0 items-center", className)}>
      {to ? (
        <Link
          to={to}
          aria-label={ariaLabel}
          className={cn(ROW_CLASSES, inset && INSET_CLASSES, "no-underline", interactive)}
        >
          {content}
        </Link>
      ) : onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className={cn(ROW_CLASSES, inset && INSET_CLASSES, "text-left", interactive)}
        >
          {content}
        </button>
      ) : (
        <div className={cn(ROW_CLASSES, inset && INSET_CLASSES)}>{content}</div>
      )}
      {actions && (
        <div className="flex shrink-0 items-center gap-0.5 pr-3">{actions}</div>
      )}
    </li>
  );
};

/** One muted line for a part with nothing to show ("No SLOs yet · Create SLO"). */
export const SectionCardMessage: React.FC<{
  children: React.ReactNode;
  /** A trailing {@link SectionCardAction} ("Create SLO"). */
  action?: React.ReactNode;
  className?: string;
}> = ({ children, action, className }) => (
  <div
    className={cn(
      "flex min-h-10 flex-wrap items-center gap-x-2 gap-y-0.5 px-4 py-2 text-sm text-muted-foreground",
      className,
    )}
  >
    <span className="min-w-0">{children}</span>
    {action}
  </div>
);

/** One line for a part that failed to load, with "Try again". It never reads as "empty". */
export const SectionCardError: React.FC<
  Pick<QueryErrorStateProps, "error" | "resource" | "onRetry">
> = (props) => <QueryErrorState compact className="px-4 py-2.5" {...props} />;

interface SectionCardActionBaseProps {
  children: React.ReactNode;
  className?: string;
  /** A small icon before the label. */
  icon?: React.ReactNode;
}

export type SectionCardActionProps = SectionCardActionBaseProps &
  (
    | ({ to: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "children" | "className">)
    | ({ to?: undefined } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className">)
  );

/** The ONE action style: a link-colored text action, never a boxed button. */
const ACTION_CLASSES = cn(
  linkClass, "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-sm px-1 text-sm font-medium disabled:pointer-events-none disabled:opacity-50 [&>svg]:size-3.5",
  focusRing,
  touchTarget,
);

/**
 * A header, footer or message action: a router link when given `to`, else a
 * button. Forwards its ref and props so it can be a popover trigger.
 */
export const SectionCardAction = React.forwardRef<
  HTMLButtonElement | HTMLAnchorElement,
  SectionCardActionProps
>(({ children, className, icon, ...props }, ref) => {
  const inner = (
    <>
      {icon}
      {children}
    </>
  );
  if (props.to !== undefined) {
    const { to, ...anchor } = props;
    return (
      <Link
        to={to}
        ref={ref as React.Ref<HTMLAnchorElement>}
        className={cn(ACTION_CLASSES, className)}
        {...anchor}
      >
        {inner}
      </Link>
    );
  }
  const { to: _unused, ...button } = props;
  return (
    <button
      type="button"
      ref={ref as React.Ref<HTMLButtonElement>}
      className={cn(ACTION_CLASSES, className)}
      {...button}
    >
      {inner}
    </button>
  );
});
SectionCardAction.displayName = "SectionCardAction";

/**
 * A compact icon-only control (move up, unpin). The accessible label is
 * required: there is no visible text.
 */
export const SectionCardIconButton = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
    label: string;
    icon: React.ReactNode;
  }
>(({ label, icon, className, ...props }, ref) => (
  <Button
    ref={ref}
    variant="ghost"
    size="icon"
    aria-label={label}
    title={label}
    className={cn("size-7 text-muted-foreground [&>svg]:size-4", className)}
    {...props}
  >
    {icon}
  </Button>
));
SectionCardIconButton.displayName = "SectionCardIconButton";

/**
 * The last row of a list that does not show everything: "Show 2 more", the
 * same words in every section. It either unfolds the rest in place
 * (`onToggle`, then reads "Show fewer") or links to the page that lists them
 * all (`to`). Renders nothing when nothing is hidden.
 */
export const ShowMoreRow: React.FC<
  { hidden: number } & (
    | { to: string; expanded?: undefined; onToggle?: undefined }
    | { to?: undefined; expanded: boolean; onToggle: () => void }
  )
> = ({ hidden, to, expanded, onToggle }) => {
  if (hidden <= 0 && !expanded) return null;
  const label = expanded ? "Show fewer" : `Show ${formatNumber(hidden)} more`;
  return (
    <div className="flex min-h-10 items-center px-3 py-1">
      {to === undefined ? (
        <SectionCardAction aria-expanded={expanded} onClick={onToggle}>
          {label}
        </SectionCardAction>
      ) : (
        <SectionCardAction to={to}>{label}</SectionCardAction>
      )}
    </div>
  );
};

/**
 * The footer action row: right-aligned {@link SectionCardAction}s that wrap on
 * a phone. Used inside a frame's `footer` AND on its own at the end of the
 * page ("Customize home"), so both read identically.
 */
export const SectionFooterRow: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <div
    className={cn(
      "flex flex-wrap items-center justify-end gap-x-4 gap-y-1",
      className,
    )}
  >
    {children}
  </div>
);

/**
 * `rows` skeleton rows of exactly the height of a real {@link SectionCardRow},
 * for a section frame that is already on screen while its list loads.
 */
export const SectionCardSkeletonRows: React.FC<{
  rows?: number;
  ariaLabel?: string;
}> = ({ rows = 2, ariaLabel }) => (
  <SectionCardList aria-label={ariaLabel}>
    {Array.from({ length: rows }, (_, index) => (
      <li
        key={index}
        data-section-skeleton-row
        className={cn("flex items-center px-4 py-2", SECTION_ROW_HEIGHT_CLASS)}
      >
        <Skeleton className="h-4 w-2/3 max-w-sm" />
      </li>
    ))}
  </SectionCardList>
);

/**
 * The loading form of a {@link SectionCard}: the same header (the title is
 * known before the data) over `rows` skeleton rows of exactly the height
 * of a real {@link SectionCardRow}, so a section whose answer has `rows` rows
 * does not move when it arrives.
 */
export const SectionCardSkeleton: React.FC<{
  title: string;
  rows?: number;
  variant?: SectionCardVariant;
  headingLevel?: 2 | 3;
  className?: string;
}> = ({ title, rows = 2, variant = "card", headingLevel, className }) => (
  <SectionCard
    title={title}
    variant={variant}
    headingLevel={headingLevel}
    className={className}
    aria-busy="true"
    data-section-skeleton
  >
    <SectionCardSkeletonRows rows={rows} ariaLabel={`Loading ${title}`} />
  </SectionCard>
);
