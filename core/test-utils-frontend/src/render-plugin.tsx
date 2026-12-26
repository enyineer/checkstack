import type { ComponentType, ReactNode } from "react";
import { render, type RenderResult } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  AppQueryClient,
  registerMentionRoutes,
  searchMentions,
} from "@checkstack/frontend-api/host";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  ApiProvider,
  ApiRegistryBuilder,
  OrpcQueryProvider,
  accessApiRef,
  loggerApiRef,
  rpcApiRef,
  type ApiRef,
  type FrontendPlugin,
  type TextResolver,
} from "@checkstack/frontend-api";
import { TextResolverProvider } from "@checkstack/frontend-api/host";
import {
  AccessDenied,
  ConfirmProvider,
  ErrorDetailsProvider,
  ToastProvider,
} from "@checkstack/ui";
import {
  evaluateGate,
  resolveRoute,
  resolveText,
  type RouteDefinition,
} from "@checkstack/common";
import {
  adminPersona,
  createPersonaAccessApi,
  type Persona,
} from "./persona";
import { createPersonaSessionApi, personaSessionApiRef } from "./persona-session";
import {
  createMockRpcApi,
  type MockApi,
  type RecordedRpcCall,
} from "./mock-rpc-api";

/** An API the test supplies in place of the default of the shell. */
export interface ApiOverride {
  ref: ApiRef<unknown>;
  impl: unknown;
}

/**
 * Supply `impl` for a core API ref (`authApiRef`, `fetchApiRef`, ...) instead
 * of the default fake. Typed: `impl` must be what the ref names.
 */
export function provideApi<T>(ref: ApiRef<T>, impl: T): ApiOverride {
  return { ref: ref as ApiRef<unknown>, impl };
}

/** What to mount. Give exactly one of `route`, `extension` or `ui`. */
export interface RenderPluginOptions {
  /**
   * The plugin under test. Needed for `route` and `extension`; its own `apis`
   * are registered like the shell does.
   */
  plugin?: FrontendPlugin;
  /**
   * Mount the page of this route of `plugin.routes`, behind its gate: a persona
   * the gate refuses sees the shell's access-denied page, and
   * `result.accessDenied` is true.
   */
  route?: RouteDefinition;
  /** Values for the route's `:params`. */
  routeParams?: Record<string, string>;
  /** Query string for the route, with or without the leading `?`. */
  search?: string;
  /**
   * Mount the component of the extension with this FULL id (`<pluginId>.<id>`)
   * from `plugin.extensions`, with `extensionProps` as the slot context.
   */
  extension?: string;
  extensionProps?: Record<string, unknown>;
  /** Mount any element (a component under test) with the same providers. */
  ui?: ReactNode;
  /** WHO views it. Default: an admin holding every rule. */
  as?: Persona;
  /** The cross-plugin APIs the page calls, typed: `[mockApi(CatalogApi, {...})]`. */
  apis?: ReadonlyArray<MockApi>;
  /** Replace a core API (`authApiRef`, ...) with your own. */
  overrides?: ApiOverride[];
  /** Resolve translatable `Text` labels; default is the English default. */
  text?: TextResolver;
}

export interface RenderPluginResult extends RenderResult {
  /** Every read on screen asks again, as after a signal or a write. */
  refetchAll: () => Promise<void>;
  /** Every procedure the page called, in call order. */
  calls: RecordedRpcCall[];
  /** The persona the page was rendered for. */
  persona: Persona;
  /** The route's gate refused the persona, so the page never mounted. */
  accessDenied: boolean;
  /** What the `#` picker offers for a text, from the plugin's `mentions`. */
  searchMentions: typeof searchMentions;
}

type PageComponent = ComponentType<Record<string, unknown>>;

async function resolveRoutePage({
  plugin,
  route,
}: {
  plugin: FrontendPlugin;
  route: RouteDefinition;
}) {
  const entry = plugin.routes?.find((candidate) => candidate.route.id === route.id);
  if (!entry) {
    throw new Error(
      `${plugin.metadata.pluginId} declares no route ${route.id}. Routes: ${(plugin.routes ?? []).map((r) => r.route.id).join(", ") || "(none)"}.`,
    );
  }
  if (entry.load) {
    const loaded = await entry.load();
    const Page = loaded.default as PageComponent;
    return { gate: entry.gate, element: <Page /> };
  }
  return { gate: entry.gate, element: entry.element };
}

async function resolveExtensionElement({
  plugin,
  id,
  props,
}: {
  plugin: FrontendPlugin;
  id: string;
  props: Record<string, unknown>;
}): Promise<ReactNode> {
  const extension = plugin.extensions?.find((candidate) => candidate.id === id);
  if (!extension) {
    throw new Error(
      `${plugin.metadata.pluginId} contributes no extension ${id}. Extensions: ${(plugin.extensions ?? []).map((e) => e.id).join(", ") || "(none)"}.`,
    );
  }
  const loaded = extension.component ? undefined : await extension.load?.();
  const Component = (extension.component ?? loaded?.default) as
    | PageComponent
    | undefined;
  if (!Component) {
    throw new Error(`Extension ${id} has no component to render.`);
  }
  return <Component {...props} />;
}

/**
 * Mount a frontend plugin's page, extension or any component with the
 * providers the app shell supplies, so a test can look at it as a given
 * persona. The query layer is REAL (`QueryClientProvider`, `OrpcQueryProvider`,
 * `usePluginClient`, `useGatedQuery`); only the network and the session are
 * replaced:
 *
 * - `apis` serve the procedures the page calls (a call to anything else fails
 *   naming it), recorded in `result.calls`.
 * - `as` is the persona; every gate (`useGateAccess`, `useProcedureAccess`,
 *   `useSurfaceAccess`, ...) is answered from the contract metadata by the real
 *   gate evaluators.
 * - A memory router, `ToastProvider` and `ConfirmProvider` (as in the shell)
 *   and the text resolver. As in the shell, only a signed-in persona reads the
 *   raw text of an error.
 *
 * Lazy pages are loaded before rendering, so queries on the result are
 * synchronous after `await renderPlugin(...)`; the data itself arrives
 * asynchronously (use `findBy*`).
 *
 * @example
 * const view = await renderPlugin({
 *   plugin: stationFrontendPlugin,
 *   route: stationRoutes.routes.home,
 *   as: userPersona({ rules: ["stations.station.read"] }),
 *   apis: [mockApi(StationApi, { listStations: async () => ({ items: [], total: 0 }) })],
 * });
 * expect(await view.findByText("Stations")).toBeTruthy();
 */
export async function renderPlugin({
  plugin,
  route,
  routeParams,
  search,
  extension,
  extensionProps = {},
  ui,
  as = adminPersona(),
  apis = [],
  overrides = [],
  text,
}: RenderPluginOptions): Promise<RenderPluginResult> {
  const targets = [route, extension, ui].filter((t) => t !== undefined);
  if (targets.length !== 1) {
    throw new Error(
      "renderPlugin needs exactly one of `route`, `extension` or `ui`.",
    );
  }
  if ((route || extension) && !plugin) {
    throw new Error("renderPlugin needs `plugin` to mount a route or extension.");
  }

  // The app does this when it registers the plugin.
  for (const mention of plugin?.mentions ?? []) registerMentionRoutes(mention);

  const calls: RecordedRpcCall[] = [];
  const queryClient = new AppQueryClient({
    defaultOptions: {
      // A failed query settles at once instead of retrying behind the test.
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });

  const registry = new ApiRegistryBuilder()
    .register(loggerApiRef, {
      info: () => {},
      error: () => {},
      warn: () => {},
      debug: () => {},
    })
    .register(accessApiRef, createPersonaAccessApi({ persona: as }))
    .register(personaSessionApiRef, createPersonaSessionApi({ persona: as }))
    .register(rpcApiRef, createMockRpcApi({ apis, calls }));
  for (const api of plugin?.apis ?? []) {
    registry.registerFactory(api.ref, (apiRegistry) =>
      api.factory({
        get: <T,>(ref: ApiRef<T>) => apiRegistry.get(ref.id) as T,
      }),
    );
  }
  for (const override of overrides) registry.register(override.ref, override.impl);

  let accessDenied = false;
  let content: ReactNode;
  let initialPath = "/";
  if (route && plugin) {
    const page = await resolveRoutePage({ plugin, route });
    initialPath = resolveRoute(route as RouteDefinition<never>, routeParams as never);
    accessDenied = !evaluateGate({ gate: page.gate, principal: as.principal });
    content = accessDenied ? <AccessDenied /> : page.element;
  } else if (extension && plugin) {
    content = await resolveExtensionElement({
      plugin,
      id: extension,
      props: extensionProps,
    });
  } else {
    content = ui;
  }

  const query = search ? (search.startsWith("?") ? search : `?${search}`) : "";
  const routed = route ? (
    <Routes>
      <Route path={route.fullPath} element={content} />
      <Route path="*" element={null} />
    </Routes>
  ) : (
    content
  );

  const tree = (
    <QueryClientProvider client={queryClient}>
      <ApiProvider registry={registry.build()}>
        <OrpcQueryProvider>
          <TextResolverProvider resolver={text ?? resolveText}>
            <ToastProvider>
              <ConfirmProvider>
                <MemoryRouter initialEntries={[`${initialPath}${query}`]}>
                  <ErrorDetailsProvider show={as.principal.isAuthenticated}>
                    {routed}
                  </ErrorDetailsProvider>
                </MemoryRouter>
              </ConfirmProvider>
            </ToastProvider>
          </TextResolverProvider>
        </OrpcQueryProvider>
      </ApiProvider>
    </QueryClientProvider>
  );

  const result = render(tree);
  return {
    ...result,
    refetchAll: () => queryClient.invalidateQueries(),
    calls,
    persona: as,
    accessDenied,
    searchMentions,
  };
}

