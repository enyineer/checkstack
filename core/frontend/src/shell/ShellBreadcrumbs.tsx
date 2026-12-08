import React, { useContext } from "react";
import { Link, useLocation } from "react-router";
import { ArrowLeft, ChevronRight } from "lucide-react";
import {
  BreadcrumbActionsSlot,
  ExtensionSlot,
  readNavigationOrigin,
} from "@checkstack/frontend-api";
import { cn, focusRing } from "@checkstack/ui";
import { BreadcrumbsContext } from "./page-context/PageContextProvider";

/**
 * The breadcrumb row under the top bar: IA trail (never history), a
 * "Back to <page>" link when a cross-area link carried an origin in history
 * state, and the breadcrumb actions (e.g. the star toggle).
 */
export function ShellBreadcrumbs(): React.ReactElement | null {
  const crumbs = useContext(BreadcrumbsContext);
  const location = useLocation();
  const origin = readNavigationOrigin(location.state);
  if (crumbs.length === 0 && origin === undefined) return null;

  return (
    <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 pb-3 text-sm">
      {origin && (
        <Link
          to={origin.href}
          className={cn(
            "inline-flex items-center gap-1 text-link hover:underline",
            focusRing,
          )}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          Back to {origin.label}
        </Link>
      )}
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex flex-wrap items-center gap-1 text-muted-foreground">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <li
                key={`${index}:${crumb.label}`}
                className="flex min-w-0 items-center gap-1"
              >
                {index > 0 && (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
                )}
                {crumb.to && !last ? (
                  <Link
                    to={crumb.to}
                    className={cn("truncate hover:text-link hover:underline", focusRing)}
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    className={cn("truncate", last && "font-bold text-foreground")}
                    aria-current={last ? "page" : undefined}
                  >
                    {crumb.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="ml-auto flex items-center gap-1">
        <ExtensionSlot slot={BreadcrumbActionsSlot} />
      </div>
    </div>
  );
}
