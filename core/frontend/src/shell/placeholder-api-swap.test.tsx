import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { useMemo, useState } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMockRpcApi } from "@checkstack/test-utils-frontend";
import {
  IaNodes,
  type GatePrincipal,
  NO_TEAM_GRANTS,
} from "@checkstack/common";
import {
  ApiProvider,
  ApiRegistryBuilder,
  OrpcQueryProvider,
  accessApiRef,
  rpcApiRef,
  type AccessApi,
} from "@checkstack/frontend-api";
import { PlaceholderApiBoundary, placeholderApi } from "@checkstack/frontend-api/host";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend";
import { HomeRoute } from "./HomeRoute";
import { LandingPage } from "./LandingPage";
import { RouteGuard } from "./RouteGuard";

afterEach(() => cleanup());

const principal: GatePrincipal = {
  isAuthenticated: true,
  accessRules: ["*"],
  isInAnyTeam: true,
  managesAnyTeam: true,
  teamGrants: NO_TEAM_GRANTS,
};

/** The shell's hook-free placeholder (registered before the auth plugin). */
function placeholder(): AccessApi {
  const allowed = () => ({ loading: false, allowed: true });
  return placeholderApi<AccessApi>({
    useAccess: allowed,
    useCanAccessType: allowed,
    useSurfaceAccess: allowed,
    useUsableAccess: allowed,
    useGateAccess: allowed,
    useGatePrincipal: () => ({ loading: false, principal }),
    useResourceAccess: () => ({
      loading: false,
      hasGlobal: true,
      canAccess: () => true,
    }),
    useIsAuthenticated: () => ({ loading: false, isAuthenticated: true }),
    useProcedureAccess: allowed,
  });
}

/** The real AccessApi calls hooks; this one calls two per method. */
function useAllowed(): { loading: boolean; allowed: boolean } {
  const [allowed] = useState(true);
  return useMemo(() => ({ loading: false, allowed }), [allowed]);
}
function real(): AccessApi {
  return {
    useAccess: useAllowed,
    useCanAccessType: useAllowed,
    useSurfaceAccess: useAllowed,
    useUsableAccess: useAllowed,
    useGateAccess: useAllowed,
    useGatePrincipal: () => {
      const [loaded] = useState(principal);
      return useMemo(() => ({ loading: false, principal: loaded }), [loaded]);
    },
    useResourceAccess: () => {
      const [hasGlobal] = useState(true);
      return useMemo(
        () => ({ loading: false, hasGlobal, canAccess: () => hasGlobal }),
        [hasGlobal],
      );
    },
    useIsAuthenticated: () => {
      const [isAuthenticated] = useState(true);
      return useMemo(() => ({ loading: false, isAuthenticated }), [isAuthenticated]);
    },
    useProcedureAccess: useAllowed,
  };
}

const authApi = {
  ...defaultAuthApi,
  useSession: () => ({ data: undefined, isPending: false }),
};

const rpcApi = createMockRpcApi({ apis: [], calls: [] });
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

/** The shell's top-level routes, as `App.tsx` mounts them. */
function Shell({ api, path }: { api: AccessApi; path: string }) {
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, api)
    .register(authApiRef, authApi)
    .register(rpcApiRef, rpcApi)
    .build();
  return (
    <QueryClientProvider client={queryClient}>
    <ApiProvider registry={registry}>
    <OrpcQueryProvider>
      <PlaceholderApiBoundary>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<HomeRoute pluginsInitializing={false} />} />
            <Route path="/monitors" element={<LandingPage node={IaNodes.monitors} />} />
            <Route
              path="/systems"
              element={
                <RouteGuard gate={{ signedIn: true }}>
                  <p>systems page</p>
                </RouteGuard>
              }
            />
          </Routes>
        </MemoryRouter>
      </PlaceholderApiBoundary>
    </OrpcQueryProvider>
    </ApiProvider>
    </QueryClientProvider>
  );
}

function renderAcrossSwap({ path }: { path: string }) {
  const errors = spyOn(console, "error");
  const view = render(<Shell api={placeholder()} path={path} />);
  act(() => {
    view.rerender(<Shell api={real()} path={path} />);
  });
  // A rebuilt registry with ANOTHER instance of the same real implementation
  // (every plugin registration rebuilds it) must not matter either.
  act(() => {
    view.rerender(<Shell api={real()} path={path} />);
  });
  const hookErrors = errors.mock.calls.filter((call) =>
    /order of Hooks|more hooks|fewer hooks/.test(String(call[0])),
  );
  errors.mockRestore();
  return { view, hookErrors };
}

// Regression (UX re-check N1): a hard load of `/` crashed the whole shell
// because HomeRoute called `useGatePrincipal()` on the hook-free placeholder
// and then on the real AccessApi, with a different hook count.
describe("PlaceholderApiBoundary across the AccessApi swap", () => {
  for (const path of ["/", "/monitors", "/systems"]) {
    it(`renders ${path} without a hook-order error`, () => {
      const { hookErrors } = renderAcrossSwap({ path });
      expect(hookErrors).toEqual([]);
    });
  }

  it("keeps rendering the guarded page after the swap", () => {
    const { view } = renderAcrossSwap({ path: "/systems" });
    expect(view.getByText("systems page")).toBeTruthy();
  });

  it("crashes without the boundary (the guard is load-bearing)", () => {
    function Unguarded({ api }: { api: AccessApi }) {
      const registry = new ApiRegistryBuilder().register(accessApiRef, api).build();
      return (
        <ApiProvider registry={registry}>
          <MemoryRouter initialEntries={["/"]}>
            <HomeRoute pluginsInitializing={false} />
          </MemoryRouter>
        </ApiProvider>
      );
    }
    const errors = spyOn(console, "error").mockImplementation(() => {});
    const view = render(<Unguarded api={placeholder()} />);
    let failed = false;
    try {
      act(() => {
        view.rerender(<Unguarded api={real()} />);
      });
    } catch {
      failed = true;
    }
    const hookErrors = errors.mock.calls.filter((call) =>
      /order of Hooks|more hooks|fewer hooks/.test(String(call[0])),
    );
    errors.mockRestore();
    expect(failed || hookErrors.length > 0).toBe(true);
  });
});
