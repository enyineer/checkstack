import React from "react";
import type { StatusKind } from "@checkstack/common";
import {
  Page,
  PageHeader,
  PageContent,
  LoadingSpinner,
  AccessDenied,
} from "..";
import type { BreadcrumbItem } from "./Breadcrumb";
import { cn } from "../utils";
import { SHELL_FILL_HEIGHT_ATTR } from "../shell-scroll";
import {
  CreateActionOwnerContext,
  useCreateActionScope,
} from "./createActionOwner";
import { usePageTitle } from "../hooks/documentTitle";

interface PageLayoutProps {
  title: string;
  subtitle?: string;
  /** Rendered before the title (see `PageHeader`'s `leading`). */
  leading?: React.ReactNode;
  actions?: React.ReactNode;
  /**
   * The page's "Create X" header action. It sits after `actions` and is
   * hidden while an {@link EmptyState} with `ownsCreateAction` (the list's
   * "No X yet" state, which carries the same call to action) is on the page,
   * and returns the moment the list has a row. Put EVERY create action of a
   * list page here, never in `actions`, so the two can never both show.
   */
  createAction?: React.ReactNode;
  /** The page object's status (see `PageHeader`'s `status`). */
  status?: StatusKind;
  /** Muted facts line under the title (see `PageHeader`'s `meta`). */
  meta?: React.ReactNode;
  loading?: boolean;
  allowed?: boolean;
  children: React.ReactNode;
  /**
   * Optional breadcrumb trail rendered above the page title. Opt-in: pages
   * without this prop are unchanged.
   */
  breadcrumbs?: BreadcrumbItem[];
  /** SPA navigation handler for breadcrumb link clicks. */
  onBreadcrumbNavigate?: (to: string) => void;
  /**
   * Make the content area fill the viewport height instead of growing with its
   * content. The page's own children then own their scrolling (e.g. a chat
   * message list), so the page itself never scrolls. Use for full-height app
   * surfaces (chat, canvases); leave off for normal document-flow pages, which
   * scroll the main area as usual. At `md` and up it relies on the bounded
   * height chain of core/frontend's App shell (`<main>` scrolls). Below `md`
   * the DOCUMENT scrolls, so the page marks itself `data-fill-height` and the
   * shell gives its content frame a definite height (the viewport minus the
   * sticky top bar): the page then fills exactly one screen and its inner
   * panes scroll, while the top bar stays pinned (see the app-shell docs,
   * "Full-height surfaces").
   */
  fillHeight?: boolean;
  maxWidth?:
    | "sm"
    | "md"
    | "lg"
    | "xl"
    | "2xl"
    | "3xl"
    | "4xl"
    | "5xl"
    | "6xl"
    | "7xl"
    | "full";
}

/** Static class names, so Tailwind sees every one (never built from a string). */
const MAX_WIDTH_CLASS: Record<NonNullable<PageLayoutProps["maxWidth"]>, string | undefined> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
  "4xl": "max-w-4xl",
  "5xl": "max-w-5xl",
  "6xl": "max-w-6xl",
  "7xl": "max-w-7xl",
  full: undefined,
};

export const PageLayout: React.FC<PageLayoutProps> = ({
  title,
  subtitle,
  leading,
  actions,
  createAction,
  status,
  meta,
  loading,
  allowed,
  children,
  breadcrumbs,
  onBreadcrumbNavigate,
  fillHeight = false,
  maxWidth = "7xl",
}) => {
  // If loading is explicitly true, show loading state
  // If loading is undefined and allowed is false, also show loading state
  // (this prevents "Access denied" flash when access rules are still being fetched)
  const isLoading =
    loading === true || (loading === undefined && allowed === false);

  // The browser tab names the page ("Secrets · Checkstack").
  usePageTitle(title);

  const createScope = useCreateActionScope();
  const showCreateAction = createAction !== undefined && createScope.visible;
  const headerActions =
    actions !== undefined && actions !== null && actions !== false
      ? showCreateAction
        ? (
            <>
              {actions}
              {createAction}
            </>
          )
        : actions
      : showCreateAction
        ? createAction
        : undefined;

  // One header for every state, so loading / denied / loaded pages can never
  // render it differently.
  const header = (
    <PageHeader
      title={title}
      subtitle={subtitle}
      leading={leading}
      actions={headerActions}
      status={status}
      meta={meta}
      breadcrumbs={breadcrumbs}
      onBreadcrumbNavigate={onBreadcrumbNavigate}
      // The header ends where the content column ends, so its actions (a
      // scope switch, a create button) line up with the cards below.
      className={MAX_WIDTH_CLASS[maxWidth]}
    />
  );

  if (isLoading) {
    return (
      <Page>
        {header}
        <PageContent>
          <div className="flex justify-center py-12">
            <LoadingSpinner />
          </div>
        </PageContent>
      </Page>
    );
  }

  // Only show access denied when loading is explicitly false and allowed is false
  if (allowed === false) {
    return (
      <Page>
        {header}
        <PageContent>
          <AccessDenied />
        </PageContent>
      </Page>
    );
  }

  return (
    <Page
      className={fillHeight ? "min-h-0" : undefined}
      {...(fillHeight ? { [SHELL_FILL_HEIGHT_ATTR]: "" } : {})}
    >
      {header}
      <PageContent
        className={fillHeight ? "flex min-h-0 flex-col" : undefined}
      >
        <div
          className={cn(
            MAX_WIDTH_CLASS[maxWidth],
            // fillHeight: fill the bounded content area and let children scroll.
            // Otherwise: normal document flow with vertical rhythm.
            fillHeight ? "flex min-h-0 flex-1 flex-col" : "space-y-6",
          )}
        >
          <CreateActionOwnerContext.Provider value={createScope.value}>
            {children}
          </CreateActionOwnerContext.Provider>
        </div>
      </PageContent>
    </Page>
  );
};
