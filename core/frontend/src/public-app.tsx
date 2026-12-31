import { NO_TEAM_GRANTS } from "@checkstack/common";
import { ConnectionNotice } from "./components/ConnectionNotice";
import { ConnectionRecovery } from "./components/ConnectionRecovery";
import { useMemo } from "react";
import { MemoryRouter, Routes, Route, useParams } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { AppQueryClient } from "@checkstack/frontend-api/host";
import {
  ApiProvider,
  ApiRegistryBuilder,
  loggerApiRef,
  accessApiRef,
  fetchApiRef,
  rpcApiRef,
  useRuntimeConfig,
  OrpcQueryProvider,
} from "@checkstack/frontend-api";
import {
  placeholderApi,
  PlaceholderApiBoundary,
  RuntimeConfigProvider,
  useRuntimeConfigLoading,
  useRuntimeConfigContext,
} from "@checkstack/frontend-api/host";
import { publicSlugFromPath } from "./public-path";
import { type BuildDetailHref } from "@checkstack/status-page-common";
import { publicEventDetailFromPath } from "@checkstack/status-page-common/host";
import {
  PerformanceProvider,
  ThemeProvider,
  DensityProvider,
  ToastProvider,
} from "@checkstack/ui";
import {
  PublicStatusPageView,
  PublicEventDetailHost,
  PublicMessage,
  PublicShell,
  PublicSkeleton,
  RendererRemotesProvider,
} from "@checkstack/status-page-frontend";
import { ConsoleLoggerApi } from "./apis/logger-api";
import { CoreFetchApi } from "./apis/fetch-api";
import { CoreRpcApi } from "./apis/rpc-api";
import { loadRendererRemotes } from "./public-renderer-remotes";

/**
 * The minimal PUBLIC bundle, mounted only on a custom-domain status host (see
 * `main.tsx`). It deliberately ships NONE of the admin app: no sidebar, auth,
 * signals, command palette, plugin loader, or router. It boots the smallest
 * provider stack that `usePluginClient` needs and renders exactly one published
 * status page, whose slug comes from the host-aware `/api/config`.
 */

const queryClient = new AppQueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Route element for a public detail page (`/:kind/:id`). Which kinds exist is
 * not known here: every kind is a page the owning plugin contributed through
 * `PublicEventDetailSlot` from its lean public remote.
 */
const EventDetailRoute: React.FC<{
  slug: string;
  backHref: string;
  buildDetailHref: BuildDetailHref;
}> = ({ slug, backHref, buildDetailHref }) => {
  const { kind = "", id = "" } = useParams();
  return (
    <PublicEventDetailHost
      slug={slug}
      kind={kind}
      id={id}
      backHref={backHref}
      // On a custom domain the detail pages live at the host ROOT, so `#`
      // mentions must use this host's real paths, not the admin origin's.
      buildDetailHref={buildDetailHref}
    />
  );
};

function PublicRoot() {
  const isLoading = useRuntimeConfigLoading();
  const { config, failure } = useRuntimeConfigContext();
  const { baseUrl } = useRuntimeConfig();

  // Core APIs only — no plugin API factories (the public bundle loads no
  // plugins). `usePluginClient(StatusPageApi)` resolves purely from rpcApiRef.
  const registry = useMemo(
    () =>
      new ApiRegistryBuilder()
        .register(loggerApiRef, new ConsoleLoggerApi())
        .register(accessApiRef, placeholderApi({
          useAccess: () => ({ loading: false, allowed: true }),
          useCanAccessType: () => ({ loading: false, allowed: true }),
          useSurfaceAccess: () => ({ loading: false, allowed: true }),
          useUsableAccess: () => ({ loading: false, allowed: true }),
          useGateAccess: () => ({ loading: false, allowed: true }),
          useGatePrincipal: () => ({
            loading: false,
            principal: {
              isAuthenticated: false,
              accessRules: [],
              isInAnyTeam: false,
              managesAnyTeam: false,
              teamGrants: NO_TEAM_GRANTS,
            },
          }),
          useResourceAccess: () => ({
            loading: false,
            hasGlobal: true,
            canAccess: () => true,
          }),
          useIsAuthenticated: () => ({
            loading: false,
            isAuthenticated: false,
          }),
          useProcedureAccess: () => ({ loading: false, allowed: true }),
        }))
        .registerFactory(fetchApiRef, () => new CoreFetchApi(baseUrl))
        .registerFactory(rpcApiRef, () => new CoreRpcApi(baseUrl))
        .build(),
    [baseUrl],
  );

  const detail = publicEventDetailFromPath({
    pathname: globalThis.location?.pathname ?? "",
  });

  if (isLoading) {
    // The same frame and skeleton the page itself starts with, so opening a page
    // is one picture that fills in, not three.
    return (
      <PublicShell>
        <PublicSkeleton kind={detail ? "detail" : "page"} silent />
        <ConnectionNotice publicPage error={failure?.error} onRetry={failure?.retry} />
      </PublicShell>
    );
  }

  // The slug comes from the custom-domain bootstrap hint, or - for a same-origin
  // public path like `/statuspage/view/:slug` - from the URL itself.
  const slug =
    config?.publicHost?.slug ??
    publicSlugFromPath(
      globalThis.location?.pathname ?? "",
      config?.publicPathPrefixes,
    );
  if (!slug) {
    // Reached this bundle on a host with no published page bound (or the
    // bootstrap hint was lost). Show a neutral message, never the admin app.
    return (
      <PublicShell>
        <PublicMessage title="No status page here">
          This domain is not connected to a published status page.
        </PublicMessage>
      </PublicShell>
    );
  }

  // On a custom-domain host the page lives at the host root (`/incident/:id`);
  // on the admin origin it lives under the public prefix
  // (`/statuspage/view/:slug/incident/:id`). Detail links are plain `<a href>`
  // full navigations to that REAL path, so they are shareable and pass the host
  // allow-list; the MemoryRouter below only decides WHICH page to show.
  const isCustomDomain = Boolean(config?.publicHost);
  const realBase = isCustomDomain ? "" : `/statuspage/view/${slug}`;
  const buildDetailHref: BuildDetailHref = ({ kind, id }) =>
    `${realBase}/${kind}/${id}`;
  const backHref = realBase || "/";

  const initialEntry = detail ? `/${detail.kind}/${detail.id}` : "/";

  return (
    <QueryClientProvider client={queryClient}>
      <ConnectionRecovery queryClient={queryClient} baseUrl={baseUrl} />
      <ApiProvider registry={registry}>
        <OrpcQueryProvider>
          {/* ToastProvider is outermost so any public view that calls
              useToast has it; PerformanceProvider does not itself depend on
              it. Mirrors the admin app's provider order. */}
          <ToastProvider>
            <PerformanceProvider>
              {/* Lets the page load third-party widget renderer remotes on
                  demand (built-in widgets need none). */}
              <RendererRemotesProvider value={loadRendererRemotes}>
                {/* Minimal in-memory router: the status view + the generic detail
                    pages. Seeded from the current path so a deep link renders
                    correctly; navigation between them is full-page. */}
                {/* No plugin replaces the placeholder AccessApi here; the
                    boundary keeps the public app on the same footing as the
                    admin shell if one ever does. */}
                <PlaceholderApiBoundary>
                <MemoryRouter initialEntries={[initialEntry]}>
                  <Routes>
                    <Route
                      path="/:kind/:id"
                      element={
                        <EventDetailRoute
                          slug={slug}
                          backHref={backHref}
                          buildDetailHref={buildDetailHref}
                        />
                      }
                    />
                    <Route
                      path="*"
                      element={
                        <PublicStatusPageView
                          slug={slug}
                          buildDetailHref={buildDetailHref}
                        />
                      }
                    />
                  </Routes>
                </MemoryRouter>
                </PlaceholderApiBoundary>
              </RendererRemotesProvider>
            </PerformanceProvider>
          </ToastProvider>
        </OrpcQueryProvider>
      </ApiProvider>
    </QueryClientProvider>
  );
}

export function PublicApp() {
  return (
    <ThemeProvider defaultTheme="system" storageKey="checkstack-ui-theme">
      <DensityProvider className="contents">
        <RuntimeConfigProvider>
          <PublicRoot />
        </RuntimeConfigProvider>
      </DensityProvider>
    </ThemeProvider>
  );
}
