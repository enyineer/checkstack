import React, { useContext } from "react";
import { Link, useLocation } from "react-router";
import { usePageContext } from "@checkstack/frontend-api";
import {
  markNavigationSourceFromClick,
  readNavigationOrigin,
} from "@checkstack/frontend-api/host";
import { BackLink, Breadcrumb, cn } from "@checkstack/ui";
import { hasBreadcrumbTrail } from "@checkstack/ui/host";
import { BreadcrumbsContext } from "./page-context/PageContextProvider";

/**
 * The row above the page title: the trail from the IA (never from history) and
 * a "Back to <page>" link when a link from another area carried its origin in
 * the history state. No row when there is neither, so the title is the first
 * thing under the top bar. On a phone it is ONE back link: to the origin when
 * there is one, else to the page above. "Not found" and "no access" bring
 * their own way back, so there is no trail above them.
 */
export function ShellBreadcrumbs(): React.ReactElement | null {
  const crumbs = useContext(BreadcrumbsContext);
  const { hasContent } = usePageContext();
  const location = useLocation();
  const origin = readNavigationOrigin(location.state);
  const showTrail = hasContent && hasBreadcrumbTrail({ items: crumbs });
  if (!showTrail && origin === undefined) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2 text-sm">
      {origin && (
        <BackLink asChild>
          <Link to={origin.href}>Back to {origin.label}</Link>
        </BackLink>
      )}
      {showTrail && (
        <Breadcrumb
          items={crumbs}
          className={cn("flex-1", origin && "max-md:hidden")}
          onClickCapture={(event) =>
            markNavigationSourceFromClick({
              source: "breadcrumb",
              target: event.target,
            })
          }
        />
      )}
    </div>
  );
}
