import React from "react";
import { useDeclarePageWithoutContent } from "@checkstack/frontend-api";
import { usePageTitle } from "../hooks/documentTitle";
import { cn } from "../utils";
import { Panel } from "./Panel";
import { ClosedPageWayOut, PageWayOut } from "./pageWayOut";

export interface AccessDeniedProps {
  /**
   * The name of the closed page, drawn as its h1. Pass it when nothing else on
   * the screen says which page this is; leave it out below a page header.
   */
  pageTitle?: string;
  /**
   * One sentence on what opens the page. Derive it from the page's gate with
   * `describeWhoCanOpen` from `@checkstack/common`.
   */
  reason?: string;
  /** Who can give access, one short sentence. */
  ask?: React.ReactNode;
  className?: string;
}

/**
 * "Access denied" for one part of a page, without the claim that the page has
 * nothing to show. Used by {@link AccessDenied} and `QueryErrorState`.
 */
export function AccessDeniedPanel({
  reason,
  ask,
  wayOut = <PageWayOut />,
  className,
}: Pick<AccessDeniedProps, "ask" | "className"> & {
  reason: string;
  /** The buttons. Default: Home and "Go back". */
  wayOut?: React.ReactNode;
}): React.ReactElement {
  return (
    <Panel padding="lg" className={cn("max-w-prose space-y-4", className)}>
      <div className="space-y-1">
        <h2 className="font-semibold text-foreground">Access denied</h2>
        <p className="text-sm text-muted-foreground">
          {reason} {ask}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {wayOut}
      </div>
    </Panel>
  );
}

/**
 * A page the person may not open: which page it is, the one reason, who to ask
 * and the way back to the page above it. For ONE object (a system, an incident) render `NotFound`
 * instead: "Access denied" would say that the object exists.
 */
export function AccessDenied({
  pageTitle,
  reason = "You do not have access to this page.",
  ask = "Ask an administrator.",
  className,
}: AccessDeniedProps): React.ReactElement {
  usePageTitle(pageTitle);
  useDeclarePageWithoutContent();
  return (
    <div className={cn("w-full space-y-4 pb-8", className)}>
      {pageTitle !== undefined && (
        <h1 className="text-2xl font-bold text-foreground [overflow-wrap:anywhere]">
          {pageTitle}
        </h1>
      )}
      <AccessDeniedPanel reason={reason} ask={ask} wayOut={<ClosedPageWayOut />} />
    </div>
  );
}
