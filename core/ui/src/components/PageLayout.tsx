import React from "react";
import { ExtensionSlot, PageActionsSlot } from "@checkstack/frontend-api";
import {
  Page,
  PageHeader,
  PageContent,
  LoadingSkeleton,
  type LoadingKind,
  AccessDenied,
} from "..";
import { cn } from "../utils";
import { SHELL_FILL_HEIGHT_ATTR } from "../shell-scroll";
import {
  CreateActionOwnerContext,
  useCreateActionScope,
} from "./createActionOwner";
import {
  PageCreateActionContext,
  useReportedCreateAction,
} from "./pageCreateAction";
import { usePageTitle } from "../hooks/documentTitle";
import type { PageHeaderStatus } from "./Page";

/**
 * Whether the person may see the page. The verdict and its loading state come
 * together: a verdict that is still loading reads as "no", so a page that
 * passed only `allowed` could not tell "denied" from "not known yet".
 */
export type PageAccess =
  | { allowed: boolean; loading: boolean }
  | { allowed?: undefined; loading?: boolean };

interface PageLayoutBaseProps {
  /** The page's name: its h1 and the browser tab. On a detail page, the object's name. */
  title: string;
  /** One sentence on what the page is for. */
  subtitle?: string;
  /** Rendered before the title (see `PageHeader`'s `leading`). */
  leading?: React.ReactNode;
  /** What the page shows while it loads: the shape of its content. */
  loadingKind?: LoadingKind;
  /** The object's status, right after its name. The only place for it on a detail page. */
  status?: PageHeaderStatus;
  /** One muted line of facts under the title: system, since when, owner. */
  meta?: React.ReactNode;
  /**
   * The page's main button ("New incident", "Resolve"). It comes first. It is
   * hidden while an {@link EmptyState} with `ownsCreateAction` (the list's
   * "No X yet" state, which carries the same button) is on the page. On a page
   * with tabs, each tab reports its own with {@link usePageCreateAction}.
   */
  createAction?: React.ReactNode;
  /** Further buttons, after the main one (Follow, Edit). */
  actions?: React.ReactNode;
  /** The "..." menu with everything that is rarely needed. Always last. */
  moreActions?: React.ReactNode;
  children: React.ReactNode;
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
  /**
   * No space below the content: another block of the SAME page follows and
   * brings the gap itself (Home stacks its lower sections under the queue).
   */
  flushBottom?: boolean;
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

export type PageLayoutProps = PageLayoutBaseProps & PageAccess;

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

/**
 * The frame of every page: title row, access and loading states, content. The
 * title row has one order everywhere: name, status, facts, main button,
 * further buttons, star, "...". For a missing object render `NotFound` instead
 * of this layout.
 */
export const PageLayout: React.FC<PageLayoutProps> = ({
  title,
  subtitle,
  leading,
  status,
  meta,
  createAction,
  actions,
  moreActions,
  loading = false,
  loadingKind = "table",
  allowed,
  children,
  fillHeight = false,
  flushBottom = false,
  maxWidth = "7xl",
}) => {
  // The browser tab names the page ("Secrets · Checkstack").
  usePageTitle(title);

  const createScope = useCreateActionScope();
  const reported = useReportedCreateAction();
  const denied = !loading && allowed === false;
  const headerActions = denied ? undefined : (
    <>
      {createScope.visible && (reported.action || createAction)}
      {actions}
      {!loading && <ExtensionSlot slot={PageActionsSlot} />}
    </>
  );

  // One header for every state, so loading / denied / loaded pages can never
  // render it differently.
  const header = (
    <PageHeader
      title={title}
      subtitle={subtitle}
      leading={leading}
      actions={headerActions}
      moreActions={denied ? undefined : moreActions}
      // Facts about something the person may not see stay out as well.
      status={denied ? undefined : status}
      meta={denied ? undefined : meta}
      // The header ends where the content column ends, so its actions (a
      // scope switch, a create button) line up with the cards below.
      className={MAX_WIDTH_CLASS[maxWidth]}
    />
  );

  if (loading) {
    return (
      <Page>
        {header}
        <PageContent className={flushBottom ? "pb-0 md:pb-0" : undefined}>
          <div className={MAX_WIDTH_CLASS[maxWidth]}>
            <LoadingSkeleton kind={loadingKind} />
          </div>
        </PageContent>
      </Page>
    );
  }

  if (denied) {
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
        className={cn(
          fillHeight && "flex min-h-0 flex-col",
          flushBottom && "pb-0 md:pb-0",
        )}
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
            <PageCreateActionContext.Provider value={reported.reporter}>
              {children}
            </PageCreateActionContext.Provider>
          </CreateActionOwnerContext.Provider>
        </div>
      </PageContent>
    </Page>
  );
};
