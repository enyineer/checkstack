import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  Outlet,
  useNavigate,
  useSearchParams,
} from "react-router";
import { AlertTriangle } from "lucide-react";
import {
  IA_SETTINGS,
  IaNodes,
  iaNodeLanding,
  NO_TEAM_GRANTS,
} from "@checkstack/common";
import {
  AppQueryClient,
  ApiProvider,
  createApiResolver,
  type HostApi,
  loggerApiRef,
  accessApiRef,
  placeholderApi,
  PlaceholderApiBoundary,
  fetchApiRef,
  rpcApiRef,
  AppBannerSlot,
  ExtensionSlot,
  getLazyContribution,
  pluginRegistry,
  SettingsShellSlot,
  ExtensionComponent,
  useSlotExtensions,
  ShellHeadlessSlot,
  ShellQueries,
  reportCaughtError,
  KioskContext,
  KIOSK_PARAM,
  ShellNavigationContext,
  type NavRevealRequest,
  type ShellNavigation,
  isKioskActive,
  RuntimeConfigProvider,
  useRuntimeConfigLoading,
  useRuntimeConfig,
  useRuntimeConfigContext,
  OrpcQueryProvider,
  readBootstrap,
} from "@checkstack/frontend-api";
import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { ConsoleLoggerApi } from "./apis/logger-api";
import { CoreFetchApi } from "./apis/fetch-api";
import { CoreRpcApi } from "./apis/rpc-api";
import {
  PageNotFound,
  ToastProvider,
  ConfirmProvider,
  PerformanceProvider,
  ThemeProvider,
  DensityProvider,
  TimeZoneBoundary,
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  AppMark,
  Button,
  Card,
  InlineCode,
  Panel,
  cn,
  focusRing,
  SHELL_MAIN_ID,
} from "@checkstack/ui";
import { SignalProvider } from "@checkstack/signal-frontend";
import { SignalAutoInvalidator } from "./components/SignalAutoInvalidator";
import {
  SessionProvider,
  authApiRef,
  defaultAuthApi,
} from "@checkstack/auth-frontend";
import { Sidebar } from "./components/Sidebar";
import {
  defaultSidebarMode,
  parseSidebarMode,
  type SidebarMode,
} from "./components/Sidebar.logic";
import { useCurrentRoute, type CurrentRoute } from "./shell/current-route";
import { GlobalScopeProvider } from "./shell/scope/GlobalScopeProvider";
import { PageContextProvider } from "./shell/page-context/PageContextProvider";
import { KioskLayout } from "./shell/KioskLayout";
import { TopBar } from "./shell/TopBar";
import { ShellScrollRestoration } from "./shell/ShellScrollRestoration";
import {
  NAV_DRAWER_QUERY,
  planReveal,
  revealEndsOnDrawerChange,
} from "./shell/shell-navigation.logic";
import { ShellBreadcrumbs } from "./shell/ShellBreadcrumbs";
import {
  RightPanel,
  RightPanelShortcuts,
  useRightPanels,
} from "./shell/RightPanel";
import { LandingPage } from "./shell/LandingPage";
import { RouteGuard } from "./shell/RouteGuard";
import { LegacyRedirectRoute } from "./components/LegacyRedirectRoute";
import { uniqueRedirectRules } from "./components/legacy-redirect.logic";
import { WorstStatusFavicon } from "./shell/WorstStatusFavicon";
import { InstanceNamespaceBanner } from "./components/InstanceNamespaceBanner";
import { PageSkeleton, ShellSkeleton } from "./components/AppSkeletons";
import { AccessApiReady } from "./shell/AccessApiReady";
import { HomeRoute } from "./shell/HomeRoute";
import { usePluginLifecycle } from "./hooks/usePluginLifecycle";
import { loadLocalPlugins, loadRemotePlugins } from "./plugin-loader";
import { useCommands, useGlobalShortcuts } from "@checkstack/command-frontend";

// Create a stable query client instance
const queryClient = new AppQueryClient({
  defaultOptions: {
    queries: {
      // Default stale time of 30 seconds for all queries
      staleTime: 30_000,
      // Keep unused data in cache for 5 minutes
      gcTime: 5 * 60 * 1000,
      // Don't refetch on window focus by default (can be overridden per query)
      refetchOnWindowFocus: false,
      // Custom retry logic: don't retry on 401/403 auth errors
      // These are definitive responses that won't succeed on retry
      retry: (failureCount, error) => {
        // Check if it's an HTTP error with status code
        const status = (error as { status?: number })?.status;
        // Also check for oRPC error codes
        const code = (error as { code?: string })?.code;

        // Don't retry on authentication/authorization errors
        if (status === 401 || status === 403) return false;
        if (code === "UNAUTHORIZED" || code === "FORBIDDEN") return false;

        // Default: retry up to 3 times for other errors
        return failureCount < 3;
      },
    },
    mutations: {
      // Mutations should not retry by default (user can re-submit)
      retry: false,
    },
  },
});

// Stable references for `useSyncExternalStore` subscription to the plugin
// registry (module scope so they don't change identity across renders).
const subscribePluginRegistry = (onChange: () => void) =>
  pluginRegistry.subscribe(onChange);
const getRegisteredPlugins = () => pluginRegistry.getPlugins();

// Shared fallbacks for lazily-loaded plugin route pages. The loading state is a
// content-area skeleton (the shell chrome stays rendered around it, so only the
// page content streams in); the error state contains a failed page load instead
// of white-screening the shell.
const ROUTE_SUSPENSE_FALLBACK = <PageSkeleton />;

// Load local + remote plugins exactly ONCE per page load, memoized at module
// scope. Registering a plugin is a non-idempotent side effect (it mutates the
// shared `pluginRegistry`), but React.StrictMode invokes the mount effect twice
// in dev - which fired `loadLocalPlugins()` twice and made the registry log a
// noisy "Plugin <id> already registered" for every bundled plugin on the
// second pass. Memoizing the promise here means the actual load runs once while
// each StrictMode effect invocation still awaits the same promise (so the
// surviving mount can flip `pluginsInitializing`). `readBootstrap()` is a pure
// read of the inlined blob, so resolving it once is correct.
let localPluginLoadPromise: Promise<void> | null = null;
let pluginLoadPromise: Promise<void> | null = null;
/**
 * The bundled (core + `plugins/*-frontend`) plugins: every nav entry, route and
 * Home section the product ships with. Settles before the runtime remotes, and
 * is what the shell waits for (see `AccessApiReady`).
 */
function ensureLocalPluginsLoaded(): Promise<void> {
  localPluginLoadPromise ??= loadLocalPlugins();
  return localPluginLoadPromise;
}
function ensurePluginsLoaded(): Promise<void> {
  if (!pluginLoadPromise) {
    const boot = readBootstrap();
    pluginLoadPromise = (async () => {
      await ensureLocalPluginsLoaded();
      await loadRemotePlugins({ enabledPlugins: boot?.enabledPlugins });
    })();
  }
  return pluginLoadPromise;
}

/**
 * Friendly, actionable fallback for a hard failure (a route page that throws /
 * fails to load, or a render error in the shell itself). Mirrors the look of
 * `@checkstack/ui`'s `QueryErrorState` — an `error`-variant Alert with a clear
 * message — but the recovery action reloads the whole page rather than retrying
 * a single query, since at this level the failed module/render can't be retried
 * in place.
 */
const ErrorFallback: React.FC<{ title: string; description: string }> = ({
  title,
  description,
}) => (
  <div className="h-full flex items-center justify-center p-8">
    <div className="w-full max-w-md">
      <Alert variant="error">
        <AlertIcon>
          <AlertTriangle className="h-4 w-4" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{title}</AlertTitle>
          <AlertDescription>{description}</AlertDescription>
        </AlertContent>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => globalThis.location.reload()}
          className="shrink-0"
        >
          Reload page
        </Button>
      </Alert>
    </div>
  </div>
);

const ROUTE_ERROR_FALLBACK = (
  <ErrorFallback
    title="This page failed to load"
    description="Something went wrong while loading this page. Reloading usually fixes it."
  />
);

// Standalone (public, no-chrome) routes - e.g. a status page reached via
// in-admin navigation - must NOT flash the admin content skeleton. Direct loads
// of these paths are served by the lean public bundle (see main.tsx); this
// neutral themed screen only covers the brief lazy-chunk load during SPA nav.
const STANDALONE_SUSPENSE_FALLBACK = <div className="min-h-dvh bg-background" />;

/**
 * Top-level error boundary for the app shell. A render error OUTSIDE a plugin
 * contribution (e.g. in the chrome, a slot, or a provider) would otherwise
 * white-screen the whole app; this contains it to a friendly, reloadable
 * fallback. Per-contribution failures are still caught closer to the source by
 * `LazyContribution`'s `PluginErrorBoundary`.
 */
class ShellErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state: { hasError: boolean } = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Checkstack shell failed to render:", error);
    // Observable by opt-in usage reporting (a no-op without a subscriber).
    reportCaughtError({ error });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-dvh bg-surface">
          <ErrorFallback
            title="Something went wrong"
            description="The app hit an unexpected error. Reloading usually fixes it."
          />
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Component that registers global keyboard shortcuts for all commands.
 * Uses react-router's navigate for SPA navigation.
 */
function GlobalShortcuts() {
  const { commands } = useCommands();
  const navigate = useNavigate();

  // Pass "*" as access since backend already filters by access
  useGlobalShortcuts(commands, navigate);

  // This component renders nothing - it only registers event listeners
  return <></>;
}

/**
 * Inner component that handles plugin lifecycle and reactive routing.
 * Must be inside SignalProvider to receive plugin signals.
 */
/** Build the element for a plugin route (lazy `load` thunk or eager `element`). */
function routeElement(
  route: {
    path: string;
    load?: () => Promise<{ default: React.ComponentType }>;
    element?: React.ReactNode;
  },
  options?: { standalone?: boolean },
): React.ReactNode {
  if (route.load) {
    const PageElement = getLazyContribution({
      id: route.path,
      load: route.load,
      suspenseFallback: options?.standalone
        ? STANDALONE_SUSPENSE_FALLBACK
        : ROUTE_SUSPENSE_FALLBACK,
      errorFallback: ROUTE_ERROR_FALLBACK,
    });
    return <PageElement />;
  }
  return route.element;
}

const SIDEBAR_MODE_KEY = "checkstack.sidebar.mode.v1";

function initialSidebarMode(): SidebarMode {
  const fallback = defaultSidebarMode({
    viewportWidth: globalThis.innerWidth,
  });
  try {
    return parseSidebarMode({
      raw: globalThis.localStorage?.getItem(SIDEBAR_MODE_KEY),
      fallback,
    });
  } catch {
    return fallback;
  }
}

/** Sidebar mode, persisted per browser; `[` toggles it. */
function useSidebarMode(): [SidebarMode, (mode: SidebarMode) => void] {
  const [mode, setModeState] = useState<SidebarMode>(initialSidebarMode);
  const setMode = useCallback((next: SidebarMode) => {
    setModeState(next);
    try {
      globalThis.localStorage?.setItem(SIDEBAR_MODE_KEY, next);
    } catch {
      // Storage unavailable (private mode): keep the in-memory choice.
    }
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "[" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      setModeState((prev) => {
        const next = prev === "rail" ? "docked" : "rail";
        try {
          globalThis.localStorage?.setItem(SIDEBAR_MODE_KEY, next);
        } catch {
          // Storage unavailable: keep the in-memory choice.
        }
        return next;
      });
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, []);
  return [mode, setMode];
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/**
 * The authenticated app chrome (Porcelain): sidebar, top bar, breadcrumb row,
 * right-hand panel, plus the global scope, page context and kiosk providers.
 * A LAYOUT route (`<Outlet/>`); only non-`standalone` routes render inside
 * it. On a kiosk-capable page `?kiosk` swaps the chrome for the wall layout.
 */
function AppShellLayout() {
  const current = useCurrentRoute();
  const [params, setParams] = useSearchParams();
  const kioskActive = isKioskActive({
    routeSupportsKiosk: current.kiosk,
    params,
  });
  const exitKiosk = useCallback(
    () =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete(KIOSK_PARAM);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const kiosk = useMemo(
    () => ({ active: kioskActive, exit: exitKiosk }),
    [kioskActive, exitKiosk],
  );

  return (
    <GlobalScopeProvider
      routeScope={current.scope}
      pathname={current.pathname}
    >
      <PageContextProvider current={current}>
        <KioskContext.Provider value={kiosk}>
          <GlobalShortcuts />
          <ShellScrollRestoration />
          <WorstStatusFavicon />
          <ShellQueries>
            <ExtensionSlot slot={ShellHeadlessSlot} />
          </ShellQueries>
          {kioskActive ? (
            <KioskLayout onExit={exitKiosk}>
              <Outlet />
            </KioskLayout>
          ) : (
            <AppChrome current={current} />
          )}
        </KioskContext.Provider>
      </PageContextProvider>
    </GlobalScopeProvider>
  );
}

/** Target of the "Skip to content" link. */
const MAIN_CONTENT_ID = SHELL_MAIN_ID;

/**
 * The shell's navigation reveal (`useShellNavigation`): lets a feature ask for
 * a sidebar entry to be shown. Owns the mobile drawer's open state.
 */
function useShellNavigationState(): {
  value: ShellNavigation;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
} {
  const [mobileNavOpen, setMobileNavOpenState] = useState(false);
  const [reveal, setReveal] = useState<NavRevealRequest | undefined>();
  // Whether the active reveal opened the drawer (so clearing it closes it).
  const openedDrawerRef = useRef(false);
  const nonceRef = useRef(0);
  const openRef = useRef(false);
  openRef.current = mobileNavOpen;

  const setMobileNavOpen = useCallback((open: boolean) => {
    setMobileNavOpenState(open);
    if (revealEndsOnDrawerChange({ open })) {
      openedDrawerRef.current = false;
      setReveal(undefined);
    }
  }, []);

  const revealNavEntry = useCallback(({ anchor }: { anchor: string }) => {
    const plan = planReveal({
      anchor,
      drawerLayout: globalThis.matchMedia(NAV_DRAWER_QUERY).matches,
      drawerOpen: openRef.current,
    });
    if (!plan.request) return;
    nonceRef.current += 1;
    setReveal({ anchor, nonce: nonceRef.current });
    if (plan.openDrawer) {
      openedDrawerRef.current = true;
      setMobileNavOpenState(true);
    }
  }, []);

  const clearReveal = useCallback(() => {
    setReveal(undefined);
    if (openedDrawerRef.current) {
      openedDrawerRef.current = false;
      setMobileNavOpenState(false);
    }
  }, []);

  const value = useMemo<ShellNavigation>(
    () => ({ mobileNavOpen, reveal, revealNavEntry, clearReveal }),
    [mobileNavOpen, reveal, revealNavEntry, clearReveal],
  );
  return { value, mobileNavOpen, setMobileNavOpen };
}

function AppChrome({ current }: { current: CurrentRoute }) {
  const {
    value: shellNavigation,
    mobileNavOpen,
    setMobileNavOpen,
  } = useShellNavigationState();
  const [sidebarMode, setSidebarMode] = useSidebarMode();
  const rightPanels = useRightPanels();

  return (
    <ShellNavigationContext.Provider value={shellNavigation}>
    <div className="bg-background text-foreground font-sans">
      {/* First focusable element: keyboard users jump past the sidebar and
          top bar straight to the page (skip-link.test.ts). */}
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:border focus:border-border focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-float"
      >
        Skip to content
      </a>
      <RightPanelShortcuts
        panels={rightPanels.panels}
        toggle={rightPanels.toggle}
      />
      {/* Scrolling contract (core/ui `shell-scroll`): below lg the shell is
          `min-h-dvh` and the DOCUMENT scrolls (the top bar is sticky, and from
          md the sidebar is sticky beside the page); from lg up it is a
          fixed-height frame and `<main>` scrolls. The root pads the top
          safe-area inset exactly ONCE, whether or not a banner renders above
          the top bar; the pinned bar then sticks at `top: inset` and the
          fixed backdrop below fills the notch strip above it. */}
      <div className="relative flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden pt-[env(safe-area-inset-top)] pb-[var(--shell-bottom-dock,0px)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <div
          aria-hidden
          data-testid="shell-inset-backdrop"
          className="fixed inset-x-0 top-0 z-40 h-[env(safe-area-inset-top)] bg-surface lg:hidden"
        />
        <InstanceNamespaceBanner />
        <ShellQueries>
          <ExtensionSlot slot={AppBannerSlot} />
        </ShellQueries>
        <div className="flex flex-1 lg:min-h-0">
          <Sidebar
            mobileOpen={mobileNavOpen}
            onMobileOpenChange={setMobileNavOpen}
            mode={sidebarMode}
            onModeChange={setSidebarMode}
          />
          <div className="flex flex-1 min-w-0 flex-col">
            <TopBar
              scope={current.scope}
              showFreshness={!current.isSettings}
              onOpenMobileNav={() => setMobileNavOpen(true)}
              rightPanels={rightPanels}
            />
            <div className="flex flex-1 lg:min-h-0">
              {/* `relative`: the page's absolutely positioned descendants
                  (every `sr-only` label) must be contained by the scroll
                  container. Without a positioned ancestor they escaped to
                  the document, made it scrollable, and `scrollIntoView`
                  then scrolled the whole shell, pushing the header and
                  banners off screen (app-shell-containment.test.ts).
                  `data-shell-scroll` marks the md+ scroller for the
                  shell-scroll helper; below lg `<main>` does not scroll
                  (`overflow-x-clip` keeps wide content from widening the
                  document) and the document does. */}
              <main
                className="relative flex flex-1 min-w-0 flex-col max-lg:overflow-x-clip lg:overflow-y-auto focus:outline-none"
                id={MAIN_CONTENT_ID}
                tabIndex={-1}
                data-shell-scroll=""
              >
                {/* `flex-1 min-h-0 flex flex-col` establishes a bounded height
                    chain so a page can fill the viewport (PageLayout
                    `fillHeight`) and scroll an inner pane instead of the
                    whole page. Below lg the chain is unbounded (the document
                    scrolls); a page that marks itself `data-fill-height`
                    gets a definite height here (viewport minus the sticky
                    top bar) so its inner panes scroll instead. */}
                <div className="flex flex-1 lg:min-h-0 flex-col px-[var(--page-gutter)] pt-4 md:pt-5 w-full max-w-7xl mx-auto max-lg:[&:has([data-fill-height])]:h-[calc(100dvh-var(--shell-top-offset))]">
                  <ShellBreadcrumbs />
                  {current.isSettings ? (
                    <SettingsShellHost>
                      <Outlet />
                    </SettingsShellHost>
                  ) : (
                    <Outlet />
                  )}
                  {/* End-of-page spacer. This container is height-bounded
                      (`flex-1 min-h-0`), so a tall page overflows it and
                      bottom PADDING here (or on `<main>`) never lands after
                      the content: the last row sat flush on the viewport edge
                      and, on a phone, under the gesture bar. A `shrink-0`
                      flex item is laid out after the last page element even
                      when the page overflows, so it always trails the content.
                      Desktop keeps only the (0) safe-area inset. */}
                  <div
                    aria-hidden
                    data-testid="shell-end-spacer"
                    className="h-[calc(1rem+env(safe-area-inset-bottom))] shrink-0 lg:h-[env(safe-area-inset-bottom)]"
                  />
                </div>
              </main>
              <RightPanel
                panels={rightPanels.panels}
                openId={rightPanels.openId}
                close={rightPanels.close}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
    </ShellNavigationContext.Provider>
  );
}

/**
 * The chrome of sign-in, sign-up and onboarding pages (`chrome: "minimal"`):
 * the product mark and the page, nothing else. No sidebar, search, freshness
 * or "Sign in" button before anyone can use them (UX critic L5).
 */
function MinimalLayout() {
  return (
    <div className="relative flex min-h-dvh flex-col bg-background pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] font-sans text-foreground lg:h-dvh lg:overflow-hidden">
      <InstanceNamespaceBanner />
      <header className="flex items-center px-4 py-3 md:px-8">
        <Link
          to="/"
          className={cn(
            "flex items-center gap-2.5 rounded text-base font-bold text-foreground",
            focusRing,
          )}
        >
          <AppMark size={20} title="Checkstack" />
          <span>Checkstack</span>
        </Link>
      </header>
      <main
        className="relative flex flex-1 flex-col px-[var(--page-gutter)] pt-4 max-lg:overflow-x-clip lg:min-h-0 lg:overflow-y-auto focus:outline-none"
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        data-shell-scroll=""
      >
        <Outlet />
        {/* End-of-page spacer: see the shell's `<main>`. */}
        <div
          aria-hidden
          data-testid="shell-end-spacer"
          className="h-[calc(1rem+env(safe-area-inset-bottom))] shrink-0"
        />
      </main>
    </div>
  );
}

/**
 * Wraps every page under `/settings` in the settings shell (section nav,
 * search, page gate) when the settings plugin is loaded; bare otherwise.
 */
function SettingsShellHost({ children }: { children: React.ReactNode }) {
  const [shell] = useSlotExtensions(SettingsShellSlot);
  if (!shell) return <>{children}</>;
  return <ExtensionComponent extension={shell} context={{ children }} />;
}

function AppContent() {
  // Enable dynamic plugin loading/unloading via signals
  usePluginLifecycle();

  // Load plugins AFTER first paint. The shell chrome mounts only once the
  // bundled plugins have all registered AND the auth plugin has replaced the
  // placeholder AccessApi (see `AccessApiReady`): the swap remounts everything
  // below the boundary, and a shell mounted earlier showed a half-filled
  // sidebar whose entries popped in as their plugins registered. The boot
  // loader (same frame as the shell) covers that window, so the first real
  // frame already has the final nav. Runtime remotes still register reactively
  // after that. `pluginsInitializing` keeps an unmatched path on a skeleton
  // instead of flashing "Not found" until the registry has filled.
  const [localPluginsLoading, setLocalPluginsLoading] = useState(true);
  const [pluginsInitializing, setPluginsInitializing] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void ensureLocalPluginsLoaded().finally(() => {
      if (!cancelled) setLocalPluginsLoading(false);
    });
    // Memoized at module scope, so StrictMode's second dev invocation reuses the
    // same in-flight load instead of re-registering every plugin.
    void ensurePluginsLoaded().finally(() => {
      if (!cancelled) setPluginsInitializing(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const allRoutes = pluginRegistry.getAllRoutes();
  const standaloneRoutes = allRoutes.filter((r) => r.chrome === "none");
  const minimalRoutes = allRoutes.filter((r) => r.chrome === "minimal");
  const shellRoutes = allRoutes.filter(
    (r) => r.chrome !== "none" && r.chrome !== "minimal",
  );
  // Old URLs (route `legacy` paths + plugin `redirects`) redirect permanently
  // to their canonical page. react-router ranks every route by specificity, so
  // a canonical page always wins over a redirect pattern of the same shape.
  const redirectRules = uniqueRedirectRules({
    rules: pluginRegistry.getRedirects(),
  });

  return (
    <AccessApiReady
      localPluginsLoading={localPluginsLoading}
      pluginsInitializing={pluginsInitializing}
      fallback={<ShellSkeleton />}
    >
    <BrowserRouter>
      <Routes>
        {/* Standalone routes: no chrome (public surfaces, e.g. status pages). */}
        {standaloneRoutes.map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={
              <RouteGuard
                gate={route.gate}
              >
                {routeElement(route, { standalone: true })}
              </RouteGuard>
            }
          />
        ))}
        {/* Sign-in and onboarding: the product mark and the page only. */}
        <Route element={<MinimalLayout />}>
          {minimalRoutes.map((route) => (
            <Route
              key={route.path}
              path={route.path}
              element={
                <RouteGuard gate={route.gate}>{routeElement(route)}</RouteGuard>
              }
            />
          ))}
        </Route>
        {/* Everything else renders inside the authenticated app shell. */}
        <Route element={<AppShellLayout />}>
          <Route
            path="/"
            element={<HomeRoute pluginsInitializing={pluginsInitializing} />}
          />
          {/* Shell landing pages for IA nodes without a page of their own. */}
          <Route
            path={iaNodeLanding(IaNodes.monitors)}
            element={<LandingPage node={IaNodes.monitors} />}
          />
          <Route
            path={iaNodeLanding(IaNodes.explore)}
            element={<LandingPage node={IaNodes.explore} />}
          />
          <Route
            path={IA_SETTINGS.landing}
            element={<LandingPage node={IaNodes.settings} />}
          />
          {/* Plugin Routes — code-split via `load` (Suspense + error boundary). */}
          {shellRoutes.map((route) => (
            <Route
              key={route.path}
              path={route.path}
              element={
                <RouteGuard
                  gate={route.gate}
                >
                  {routeElement(route)}
                </RouteGuard>
              }
            />
          ))}
          {/* Permanent redirects from old URLs (query string and hash kept). */}
          {redirectRules.map((rule) => (
            <Route
              key={`redirect:${rule.path}`}
              path={rule.path}
              element={<LegacyRedirectRoute rule={rule} />}
            />
          ))}
          {/* Catch-all: while plugins are still registering, an unmatched path
              may simply belong to a not-yet-loaded plugin - show a skeleton
              rather than flashing "Not found". */}
          <Route
            path="*"
            element={pluginsInitializing ? <PageSkeleton /> : <PageNotFound />}
          />
        </Route>
      </Routes>
    </BrowserRouter>
    </AccessApiReady>
  );
}

/**
 * App wrapper that provides APIs and waits for runtime config to load.
 */
function AppWithApis() {
  const isConfigLoading = useRuntimeConfigLoading();
  const { error: configError, config: runtimeConfig } =
    useRuntimeConfigContext();
  const { baseUrl } = useRuntimeConfig();

  // Subscribe to the plugin registry so the API registry below rebuilds when
  // plugins register/unregister at runtime (e.g. a remotely-installed plugin),
  // picking up their `apis` factories. `getPlugins()` returns an immutable
  // snapshot whose reference changes on every registry change.
  const plugins = useSyncExternalStore(
    subscribePluginRegistry,
    getRegisteredPlugins,
  );

  // The host's own APIs. They depend only on the base URL, so their instances
  // survive every plugin registration (the registry below is rebuilt, the
  // stateful APIs are not).
  const hostApis = useMemo(
    (): HostApi[] => [
      { ref: loggerApiRef, impl: new ConsoleLoggerApi() },
      {
        ref: accessApiRef,
        impl: placeholderApi({
        // Default to allow all if no auth plugin present (mirrors useAccess).
        useAccess: () => ({ loading: false, allowed: true }),
        useCanAccessType: () => ({ loading: false, allowed: true }),
        useSurfaceAccess: () => ({ loading: false, allowed: true }),
          useUsableAccess: () => ({ loading: false, allowed: true }),
        useGateAccess: () => ({ loading: false, allowed: true }),
        useGatePrincipal: () => ({
          loading: false,
          principal: {
            isAuthenticated: true,
            accessRules: ["*"],
            isInAnyTeam: true,
            managesAnyTeam: true,
            teamGrants: NO_TEAM_GRANTS,
          },
        }),
        useResourceAccess: () => ({
          loading: false,
          hasGlobal: true,
          canAccess: () => true,
        }),
        useIsAuthenticated: () => ({ loading: false, isAuthenticated: true }),
        useProcedureAccess: () => ({ loading: false, allowed: true }),
      }),
      },
      // Safe default so the shell (sidebar's useAccessRules) can render BEFORE
      // the auth plugin loads; the plugin's factory replaces it on register.
      { ref: authApiRef, impl: defaultAuthApi },
      { ref: fetchApiRef, impl: new CoreFetchApi(baseUrl) },
      { ref: rpcApiRef, impl: new CoreRpcApi(baseUrl) },
    ],
    [baseUrl],
  );
  const apiResolver = useRef(createApiResolver());
  // Lazy, memoized, order-independent resolution of every plugin's `apis`
  // (see `createApiResolver`): an unrelated plugin registering does not rebuild
  // the APIs that did not change.
  const apiRegistry = useMemo(
    () => apiResolver.current.resolve({ hostApis, plugins }),
    [hostApis, plugins],
  );

  // Show a shell skeleton while fetching runtime config and probing baseUrl.
  // With the inlined bootstrap this is rarely hit on the admin origin (config
  // is seeded synchronously); it covers the dev server / a cross-origin baseUrl.
  if (isConfigLoading) {
    return <ShellSkeleton />;
  }

  // Config probe failed — baseUrl is not reachable (misconfigured BASE_URL).
  // Surface a clear diagnostic rather than a broken empty dashboard.
  if (!runtimeConfig || configError) {
    // Derive the suggested BASE_URL from the URL the user actually has open
    // in their browser — that's almost certainly the value they want.
    const suggestedBaseUrl =
      globalThis.window !== undefined && globalThis.location?.origin
        ? globalThis.location.origin
        : "http://localhost:3000";

    return (
      <div className="h-dvh flex items-center justify-center bg-surface p-8">
        <Card className="w-full max-w-lg space-y-4 border-destructive/50 p-8 text-center">
          <AlertTriangle
            aria-hidden
            className="mx-auto size-8 text-status-down-text"
          />
          <h1 className="text-xl font-bold text-destructive">
            Cannot connect to Checkstack backend
          </h1>
          <p className="text-sm text-muted-foreground">
            The app loaded but its configured <InlineCode>BASE_URL</InlineCode>{" "}
            is not reachable. Make sure it matches the URL + port your
            container or reverse proxy exposes.
          </p>
          <Panel tone="inset" className="space-y-1 text-left font-mono text-sm">
            <p className="text-muted-foreground">
              # Based on the URL you opened, try:
            </p>
            <p className="text-foreground">BASE_URL={suggestedBaseUrl}</p>
          </Panel>
          <p className="text-sm text-muted-foreground">
            After updating your <InlineCode>.env</InlineCode>, recreate the
            container:
          </p>
          <Panel tone="inset" className="text-left font-mono text-sm">
            <p className="text-foreground">
              docker compose up -d --force-recreate
            </p>
          </Panel>
          {configError && (
            <p className="[overflow-wrap:anywhere] text-xs text-muted-foreground">
              {configError.message}
            </p>
          )}
        </Card>
      </div>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider registry={apiRegistry}>
        <OrpcQueryProvider>
          <SessionProvider>
            <SignalProvider backendUrl={baseUrl}>
              <SignalAutoInvalidator />
              <ToastProvider>
                <PerformanceProvider>
                  {/* A changed display time zone remounts the app content so every
                      timestamp re-renders in the new zone. */}
                  <TimeZoneBoundary>
                    {/* The one confirmation dialog behind `useConfirm()`. */}
                    <ConfirmProvider>
                      {/* Remounts the app once the auth plugin replaces the
                          hook-free AccessApi placeholder, so no component
                          renders across that swap with a different hook
                          count (UX re-check N1: a hard load of / crashed). */}
                      <PlaceholderApiBoundary>
                        <AppContent />
                      </PlaceholderApiBoundary>
                    </ConfirmProvider>
                  </TimeZoneBoundary>
                </PerformanceProvider>
              </ToastProvider>
            </SignalProvider>
          </SessionProvider>
        </OrpcQueryProvider>
      </ApiProvider>
      {/* DevTools only in development - toggle with keyboard or floating button */}
      <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
    </QueryClientProvider>
  );
}

function App() {
  return (
    <ThemeProvider defaultTheme="system" storageKey="checkstack-ui-theme">
      <DensityProvider className="contents">
        <ShellErrorBoundary>
          <RuntimeConfigProvider>
            <AppWithApis />
          </RuntimeConfigProvider>
        </ShellErrorBoundary>
      </DensityProvider>
    </ThemeProvider>
  );
}

export default App;
