import React, { useEffect } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { SettingsPageContext } from "@checkstack/frontend-api";
import { AUTH_RETURN_TO_PARAM, authRoutes } from "@checkstack/auth-common";
import { aboutRoutes } from "@checkstack/about-common";
import {
  AccessDenied,
  EmptyState,
  LoadingSpinner,
  cn,
  focusRing,
  usePerformance,
} from "@checkstack/ui";
import {
  deniedHint,
  deniedOutcome,
  fieldAnchorFromHash,
  firstSettingsPath,
  parseSettingsPath,
  resolveSettingsLocation,
} from "../settings-route.logic";
import { useSettingsModel } from "../useSettingsModel";
import { SettingsNav } from "./SettingsNav";
import { SettingsSearch } from "./SettingsSearch";

/** Outline a deep-linked field for this long. */
const HIGHLIGHT_MS = 1600;
/** Give a lazily loaded page this long to mount the anchor target. */
const ANCHOR_RETRY_MS = 120;
const ANCHOR_RETRIES = 15;

/**
 * Scroll to the deep-linked target once it exists: a `#field-<id>` anchor
 * (briefly outlined with the focus ring; static when motion is reduced) or,
 * on a stacked page, the active section's card.
 */
function useScrollToTarget({
  targetId,
  highlight,
}: {
  targetId: string | undefined;
  highlight: boolean;
}): void {
  const { isLowPower } = usePerformance();
  useEffect(() => {
    if (!targetId) return;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let clear: ReturnType<typeof setTimeout> | undefined;
    const tryScroll = () => {
      const element = document.querySelector<HTMLElement>(
        `#${CSS.escape(targetId)}`,
      );
      if (!element) {
        attempts += 1;
        if (attempts < ANCHOR_RETRIES) {
          retry = setTimeout(tryScroll, ANCHOR_RETRY_MS);
        }
        return;
      }
      element.scrollIntoView({
        block: "start",
        behavior: isLowPower ? "auto" : "smooth",
      });
      if (highlight) {
        element.dataset.settingsHighlight = "true";
        clear = setTimeout(() => {
          delete element.dataset.settingsHighlight;
        }, HIGHLIGHT_MS);
      }
    };
    tryScroll();
    return () => {
      if (retry) clearTimeout(retry);
      if (clear) clearTimeout(clear);
    };
  }, [targetId, highlight, isLowPower]);
}

/**
 * The settings area: a left column with "Search settings" and the section
 * nav (Personal / Organization / Platform with their audience), and the page
 * on the right. Every registered settings page is gated here by its
 * descriptor's section gates, so a page the caller cannot see renders the
 * standard access-denied state (never a blank page).
 */
export function SettingsShell({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const { pathname, hash } = useLocation();
  const model = useSettingsModel();
  const location = resolveSettingsLocation({
    pathname,
    allPages: model.allPages,
    visiblePages: model.visiblePages,
    layouts: model.layouts,
  });
  const view = location.kind === "page" ? location.view : undefined;
  const fieldAnchor = fieldAnchorFromHash(hash);
  const sectionAnchor =
    view?.layout === "stack" && view.activeSectionId
      ? `section-${view.activeSectionId}`
      : undefined;
  useScrollToTarget({
    targetId: fieldAnchor ?? sectionAnchor,
    highlight: fieldAnchor !== undefined,
  });

  let body: React.ReactNode;
  switch (location.kind) {
    case "index": {
      const first = firstSettingsPath({ pages: model.visiblePages });
      if (first) body = <Navigate replace to={first} />;
      else if (model.loading || model.allPages.length === 0) {
        body = <LoadingSpinner />;
      } else {
        body = (
          <EmptyState
            title="No settings for you here"
            description="You do not have access to any settings page."
          />
        );
      }
      break;
    }
    case "denied": {
      const outcome = deniedOutcome({
        loading: model.loading,
        isAuthenticated: model.isAuthenticated,
      });
      if (outcome === "loading") body = <LoadingSpinner />;
      else if (outcome === "sign-in") {
        const login = resolveRoute(authRoutes.routes.login);
        const returnTo = new URLSearchParams({
          [AUTH_RETURN_TO_PARAM]: pathname,
        });
        body = <Navigate replace to={`${login}?${returnTo.toString()}`} />;
      } else {
        body = (
          <AccessDenied
            // Replaces the page (and its header): the screen's one h1.
            titleAs="h1"
            hint={deniedHint({
              page: location.page,
              segment: parseSettingsPath(pathname).segment,
            })}
          />
        );
      }
      break;
    }
    case "page": {
      body = (
        <SettingsPageContext.Provider value={location.view}>
          {children}
        </SettingsPageContext.Provider>
      );
      break;
    }
    default: {
      body = children;
    }
  }

  const activePageId = parseSettingsPath(pathname).pageId;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 md:flex-row">
      <aside
        aria-label="Settings"
        className="flex shrink-0 flex-col gap-4 md:w-56"
      >
        <SettingsSearch pages={model.visiblePages} />
        <SettingsNav
          pages={model.visiblePages}
          links={model.visibleLinks}
          activePageId={activePageId}
        />
        <Link
          to={resolveRoute(aboutRoutes.routes.page)}
          className={cn(
            "hidden px-2 text-sm text-link hover:underline md:block",
            focusRing,
          )}
        >
          About Checkstack
        </Link>
      </aside>
      <div className="min-w-0 flex-1 [&_[data-settings-highlight]]:rounded [&_[data-settings-highlight]]:outline [&_[data-settings-highlight]]:outline-2 [&_[data-settings-highlight]]:outline-offset-2 [&_[data-settings-highlight]]:outline-link">
        {body}
      </div>
    </div>
  );
}
