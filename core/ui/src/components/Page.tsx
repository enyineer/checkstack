import React from "react";
import type { StatusOrNeutral } from "@checkstack/common";
import { cn } from "../utils";
import { StatusBadge } from "./status/StatusBadge";

interface PageProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export const Page = React.forwardRef<HTMLDivElement, PageProps>(
  ({ className, children, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex flex-col w-full h-full", className)}
      {...props}
    >
      {children}
    </div>
  ),
);
Page.displayName = "Page";

/**
 * The status of the page's object: a status ("up", "down"), or a status with
 * the object's own word for it ("In progress", "Resolved").
 */
export type PageHeaderStatus =
  | StatusOrNeutral
  | { kind: StatusOrNeutral; label: string };

interface PageHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  subtitle?: string;
  /**
   * Rendered before the title when set, e.g. a user's avatar on their
   * profile. Keep it at most 2.5rem so the title row keeps its height.
   */
  leading?: React.ReactNode;
  /** Buttons at the right of the title (below it on a phone), main one first. */
  actions?: React.ReactNode;
  /**
   * The "..." menu. It stays in the first row of the buttons, also when those
   * need a second row on a phone. Without buttons it stays beside the title.
   */
  moreActions?: React.ReactNode;
  /** The page object's status, shown as glyph + word right after the title. */
  status?: PageHeaderStatus;
  /**
   * A muted line under the title for facts about the object (owner, per
   * environment status, ...). Rendered after `subtitle`.
   */
  meta?: React.ReactNode;
}

export const PageHeader = React.forwardRef<HTMLDivElement, PageHeaderProps>(
  (
    {
      className,
      title,
      subtitle,
      leading,
      actions,
      moreActions,
      status,
      meta,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      className={cn(
        // No space above: the title is the first thing under the top bar (or
        // under the breadcrumb, which brings its own gap).
        "pb-2",
        className,
      )}
      {...props}
    >
      {/* Buttons go below the title on a phone. A lone "..." does not get a
          row of its own: it stays beside the title. Asked of the DOM, because a
          page's buttons may all turn out to draw nothing. */}
      <div className="flex flex-col items-start justify-between gap-3 [&:has([data-page-buttons]:empty)]:flex-row md:flex-row md:flex-wrap md:items-center">
        {/* The title block grows into the free width but keeps at least 16rem,
            so a long subtitle wraps inside it instead of running under the
            actions. When the actions do not fit beside that, the row wraps and
            they move to their own line rather than squeezing the title.
            `w-full min-w-0`: on a phone the block is a column item, and one
            long word would otherwise make it wider than the page. */}
        <div className="w-full min-w-0 space-y-1 md:w-auto md:min-w-64 md:flex-1">
          <div className="flex items-center gap-3">
            {leading}
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              {/* The ONE h1 of the page: screen-reader heading navigation
                  starts at the page title (sections below are h2). A name or a
                  URL without spaces breaks anywhere rather than be cut off. */}
              <h1 className="min-w-0 text-2xl font-bold text-foreground [overflow-wrap:anywhere]">
                {title}
              </h1>
              {status && (
                <StatusBadge
                  {...(typeof status === "string" ? { status } : { status: status.kind, label: status.label })}
                />
              )}
            </div>
          </div>
          {subtitle && (
            <p className="text-muted-foreground [overflow-wrap:anywhere]">{subtitle}</p>
          )}
          {meta && (
            <div className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{meta}</div>
          )}
        </div>
        {(actions || moreActions) && (
          // `max-w-full` + `flex-wrap`: a toolbar wider than the page wraps
          // its buttons instead of overflowing. Pages usually pass their
          // buttons inside their own `<div className="flex ...">`; the
          // `[&>div]:flex-wrap` makes that wrapper wrap too, so no page has
          // to remember it for the header to work on a phone.
          // The menu is a sibling of the wrapping buttons, so it never wraps
          // onto a row of its own.
          <div className="flex max-w-full shrink-0 items-start gap-2">
            <div
              data-page-buttons=""
              className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden [&>div]:flex-wrap"
            >
              {actions}
            </div>
            {moreActions && <div className="shrink-0 empty:hidden">{moreActions}</div>}
          </div>
        )}
      </div>
    </div>
  ),
);
PageHeader.displayName = "PageHeader";

interface PageContentProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export const PageContent = React.forwardRef<HTMLDivElement, PageContentProps>(
  ({ className, children, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex-1 py-3 pt-2 md:py-6 md:pt-2", className)}
      {...props}
    >
      {children}
    </div>
  ),
);
PageContent.displayName = "PageContent";
