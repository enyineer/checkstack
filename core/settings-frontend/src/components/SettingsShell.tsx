import React, { useEffect, useMemo, useSyncExternalStore } from "react";
import { Navigate, useLocation } from "react-router";
import { resolveRoute } from "@checkstack/common";
import {
  SettingsPageContext,
  matchRouteId,
  pluginRegistry,
  resolveRedirect,
  useFindabilityPageEvent,
  useText,
} from "@checkstack/frontend-api";
import { AUTH_RETURN_TO_PARAM, authRoutes } from "@checkstack/auth-common";
import {
  AccessDenied,
  EmptyState,
  LoadingSpinner,
  PageNotFound,
  usePerformance,
} from "@checkstack/ui";
import {
  anchorFromHash,
  deniedOutcome,
  deniedText,
  firstSettingsPath,
  parseSettingsPath,
  resolveSettingsLocation,
} from "../settings-route.logic";
import { useSettingsModel } from "../useSettingsModel";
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

const subscribeRegistry = (onChange: () => void) =>
  pluginRegistry.subscribe(onChange);
const readRoutes = () => pluginRegistry.getAllRoutes();
const readLoading = () => pluginRegistry.isLoading();

/**
 * An address whose last part is not a section of the page. Old addresses look
 * like that (`/settings/secrets/<name>`, before a secret got its own path), and
 * the page's section route catches them before the app's redirects can, so they
 * are followed here. While plugins still load, one of them may bring the
 * section. Otherwise there is no such page.
 */
function UnknownSection(): React.ReactElement {
  const location = useLocation();
  const loading = useSyncExternalStore(subscribeRegistry, readLoading);
  const target = resolveRedirect({
    pathname: location.pathname,
    search: location.search,
    hash: location.hash,
    rules: pluginRegistry.getRedirects(),
  });
  if (target !== undefined) {
    return <FollowRedirect to={target} state={location.state} />;
  }
  return loading ? <LoadingSpinner /> : <PageNotFound />;
}

function FollowRedirect({
  to,
  state,
}: {
  to: string;
  state: unknown;
}): React.ReactElement {
  // Counted by usage reporting (opt-in), like every other old address.
  useFindabilityPageEvent("page.legacyRedirect");
  return <Navigate replace to={to} state={state} />;
}

/**
 * The settings area's page host. The settings nav is NOT here: under
 * `/settings` it replaces the app sidebar (`SettingsSidebar`, a sidebar
 * mode), so the page gets the whole column. Every registered settings page is
 * gated here by its descriptor's section gates, so a page the caller cannot
 * see renders the standard access-denied state (never a blank page). A phone
 * gets "Search settings" at the top of the body.
 */
export function SettingsShell({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const { pathname, search, hash } = useLocation();
  const t = useText();
  const model = useSettingsModel();
  const routes = useSyncExternalStore(subscribeRegistry, readRoutes);
  const matchedRouteId = useMemo(
    () =>
      matchRouteId({ pathname, routes })?.routeId,
    [pathname, routes],
  );
  const location = resolveSettingsLocation({
    pathname,
    allPages: model.allPages,
    visiblePages: model.visiblePages,
    layouts: model.layouts,
    matchedRouteId,
  });
  const view = location.kind === "page" ? location.view : undefined;
  const hashAnchor = anchorFromHash(hash);
  const sectionAnchor =
    view?.layout === "stack" && view.activeSectionId
      ? `section-${view.activeSectionId}`
      : undefined;
  useScrollToTarget({
    targetId: hashAnchor ?? sectionAnchor,
    // A deep link to a section is cued like a deep link to a field, so
    // landing on a long page shows where you were sent.
    highlight: hashAnchor !== undefined || sectionAnchor !== undefined,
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
          // The whole address: a link from a chat message carries its request
          // in the query.
          [AUTH_RETURN_TO_PARAM]: `${pathname}${search}${hash}`,
        });
        body = <Navigate replace to={`${login}?${returnTo.toString()}`} />;
      } else {
        body = (
          <AccessDenied
            // Replaces the page (and its header), so it names the page.
            pageTitle={t(location.page.label)}
            {...deniedText({
              page: location.page,
              segment: parseSettingsPath(pathname).segment,
            })}
          />
        );
      }
      break;
    }
    case "unknownSection": {
      body = <UnknownSection />;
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {/* The page list lives in the sidebar (settings mode); on a phone the
          sidebar is the drawer, so the search sits at the top of the body. */}
      <div className="md:hidden">
        <SettingsSearch pages={model.visiblePages} />
      </div>
      <div className="min-w-0 flex-1 [&_[data-settings-highlight]]:rounded [&_[data-settings-highlight]]:outline [&_[data-settings-highlight]]:outline-2 [&_[data-settings-highlight]]:outline-offset-2 [&_[data-settings-highlight]]:outline-link">
        {body}
      </div>
    </div>
  );
}
