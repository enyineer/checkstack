import React from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { cn, focusRing, touchTarget, touchTargetHeight } from "../utils";
import { BackLink } from "./BackLink";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";

/** A single breadcrumb entry. Omit `to` for the current (non-link) page. */
export interface BreadcrumbItem {
  /** Visible label for the crumb. */
  label: string;
  /** The page the crumb opens. The last crumb is the current page: never a link. */
  to?: string;
  /** Further pages the crumb stands for (a system in several groups): a "+N" menu. */
  more?: readonly { label: string; to: string }[];
}

export interface BreadcrumbProps extends React.HTMLAttributes<HTMLElement> {
  /** Ordered list of crumbs, root first, current page last. */
  items: readonly BreadcrumbItem[];
}

/**
 * Whether a trail is worth drawing. A trail of one crumb is just this page's
 * own name, which the page title right below already says. A crumb with `more`
 * pages is a real choice, so it stays.
 */
export function hasBreadcrumbTrail({
  items,
}: {
  items: readonly BreadcrumbItem[];
}): boolean {
  return items.length > 1 || items.some((item) => (item.more?.length ?? 0) > 0);
}

/** The nearest page above the current one: the phone's one way back. */
function parentOf(items: readonly BreadcrumbItem[]): BreadcrumbItem | undefined {
  return items.slice(0, -1).findLast((item) => item.to !== undefined);
}

function MoreCrumbs({
  more,
}: {
  more: NonNullable<BreadcrumbItem["more"]>;
}): React.ReactElement {
  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          "rounded border border-border bg-card px-1 text-xs hover:text-link",
          focusRing,
          touchTarget,
        )}
        aria-label={`${more.length} more: ${more.map((item) => item.label).join(", ")}`}
      >
        +{more.length}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-48 p-1">
        <ul>
          {more.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                className={cn(
                  "flex items-center rounded px-2 py-1 text-sm text-foreground hover:bg-surface-inset hover:text-link",
                  focusRing,
                  touchTargetHeight,
                )}
              >
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Where a page sits: "Settings > Organization > Secrets". On a phone the trail
 * does not fit without cutting every step, so it is ONE back link to the page
 * above. Renders nothing when there is nothing above the page.
 */
export const Breadcrumb = React.forwardRef<HTMLElement, BreadcrumbProps>(
  ({ items, className, ...props }, ref) => {
    if (!hasBreadcrumbTrail({ items })) return null;
    const parent = parentOf(items);
    return (
      <nav
        ref={ref}
        aria-label="Breadcrumb"
        data-nav-ok="breadcrumb trail"
        className={cn("min-w-0 text-sm text-muted-foreground", className)}
        {...props}
      >
        {parent?.to !== undefined && (
          <BackLink asChild className="max-w-full md:hidden">
            <Link to={parent.to}>
              <span className="min-w-0 truncate">{parent.label}</span>
            </Link>
          </BackLink>
        )}
        <ol className="flex flex-nowrap items-center gap-1 max-md:hidden">
          {items.map((item, index) => {
            const last = index === items.length - 1;
            return (
              <li
                key={`${index}:${item.label}`}
                className="flex min-w-0 items-center gap-1"
              >
                {index > 0 && (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
                )}
                {item.to !== undefined && !last ? (
                  <Link
                    to={item.to}
                    className={cn(
                      // ui-kit-allow: unmarked-link the trail is navigation, its separators mark the links
                      "truncate rounded-sm hover:text-link hover:underline",
                      focusRing,
                      touchTarget,
                    )}
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    className={cn("truncate", last && "font-bold text-foreground")}
                    aria-current={last ? "page" : undefined}
                  >
                    {item.label}
                  </span>
                )}
                {item.more && item.more.length > 0 && <MoreCrumbs more={item.more} />}
              </li>
            );
          })}
        </ol>
      </nav>
    );
  },
);
Breadcrumb.displayName = "Breadcrumb";
