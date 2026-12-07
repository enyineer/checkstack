import React from "react";
import type { LucideIcon } from "lucide-react";
import type { StatusKind } from "@checkstack/common";
import { cn } from "../utils";
import { Breadcrumb, type BreadcrumbItem } from "./Breadcrumb";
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

interface PageHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  subtitle?: string;
  /**
   * @deprecated Porcelain page headers show no icon. Accepted (and ignored)
   * so existing callers keep compiling; the sidebar and breadcrumbs carry the
   * location instead.
   */
  icon?: LucideIcon;
  /**
   * Rendered before the title when set, e.g. a user's avatar on their
   * profile. Keep it at most 2.5rem so the title row keeps its height.
   */
  leading?: React.ReactNode;
  actions?: React.ReactNode;
  /** The page object's status, shown as glyph + word right after the title. */
  status?: StatusKind;
  /**
   * A muted line under the title for facts about the object (owner, per
   * environment status, ...). Rendered after `subtitle`.
   */
  meta?: React.ReactNode;
  /**
   * Optional breadcrumb trail rendered above the title. Opt-in: pages without
   * this prop are unchanged. Provide a `onBreadcrumbNavigate` handler to route
   * crumb clicks through the SPA router.
   */
  breadcrumbs?: BreadcrumbItem[];
  /** SPA navigation handler for breadcrumb link clicks. */
  onBreadcrumbNavigate?: (to: string) => void;
}

export const PageHeader = React.forwardRef<HTMLDivElement, PageHeaderProps>(
  (
    {
      className,
      title,
      subtitle,
      icon: _icon,
      leading,
      actions,
      status,
      meta,
      breadcrumbs,
      onBreadcrumbNavigate,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      className={cn(
        "flex flex-col gap-1 py-3 pb-2 md:py-6 md:pb-2",
        className,
      )}
      {...props}
    >
      {breadcrumbs && breadcrumbs.length > 0 && (
        <Breadcrumb items={breadcrumbs} onNavigate={onBreadcrumbNavigate} />
      )}
      <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:flex-wrap md:items-center">
        {/* The title block grows into the free width but keeps at least 16rem,
            so a long subtitle wraps inside it instead of running under the
            actions. When the actions do not fit beside that, the row wraps and
            they move to their own line rather than squeezing the title. */}
        <div className="space-y-1 md:min-w-64 md:flex-1">
          <div className="flex items-center gap-3">
            {leading}
            <h2 className="min-w-0 break-words text-2xl font-bold text-foreground">{title}</h2>
            {status && <StatusBadge status={status} />}
          </div>
          {subtitle && <p className="text-muted-foreground">{subtitle}</p>}
          {meta && (
            <div className="text-sm text-muted-foreground">{meta}</div>
          )}
        </div>
        {actions && (
          // `max-w-full` + `flex-wrap`: a toolbar wider than the page wraps
          // its buttons instead of overflowing. Pages usually pass their
          // buttons inside their own `<div className="flex ...">`; the
          // `[&>div]:flex-wrap` makes that wrapper wrap too, so no page has
          // to remember it for the header to work on a phone.
          <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 [&>div]:flex-wrap">
            {actions}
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
