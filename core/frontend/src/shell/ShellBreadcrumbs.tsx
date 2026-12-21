import React, { useContext } from "react";
import { Link, useLocation } from "react-router";
import { ArrowLeft, ChevronRight } from "lucide-react";
import {
  BreadcrumbActionsSlot,
  ExtensionSlot,
  markNavigationSourceFromClick,
  readNavigationOrigin,
} from "@checkstack/frontend-api";
import {
  cn,
  focusRing,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import { BreadcrumbsContext } from "./page-context/PageContextProvider";
import { shouldShowBreadcrumbTrail } from "./page-context/breadcrumbs.logic";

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
  // A trail of one crumb is just this page's name, which the page title right
  // below already says ("Home" over a "Home" heading): no trail, only the
  // row's actions (the star). `more` crumbs are a real choice, so they stay.
  const showTrail = shouldShowBreadcrumbTrail({ crumbs });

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
      {showTrail && (
      <nav
        aria-label="Breadcrumb"
        data-nav-ok="breadcrumb trail"
        className="min-w-0 flex-1"
        onClickCapture={(event) =>
          markNavigationSourceFromClick({
            source: "breadcrumb",
            target: event.target,
          })
        }
      >
        <ol className="flex flex-nowrap items-center gap-1 text-muted-foreground">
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
                {crumb.more && crumb.more.length > 0 && (
                  <Popover>
                    <PopoverTrigger
                      className={cn(
                        "rounded border border-border bg-card px-1 text-xs hover:text-link",
                        focusRing,
                      )}
                      aria-label={`${crumb.more.length} more: ${crumb.more
                        .map((item) => item.label)
                        .join(", ")}`}
                    >
                      +{crumb.more.length}
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-48 p-1">
                      <ul>
                        {crumb.more.map((item) => (
                          <li key={item.to}>
                            <Link
                              to={item.to}
                              className={cn(
                                "block truncate rounded px-2 py-1 text-sm text-foreground hover:bg-surface-inset hover:text-link",
                                focusRing,
                              )}
                            >
                              {item.label}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </PopoverContent>
                  </Popover>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      )}
      {/* Never wraps under the trail on a phone: the trail truncates instead. */}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <ExtensionSlot slot={BreadcrumbActionsSlot} />
      </div>
    </div>
  );
}
