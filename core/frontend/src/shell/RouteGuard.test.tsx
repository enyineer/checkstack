import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, jest, spyOn } from "bun:test";
import React, { useState } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import {
  ApiProvider,
  ApiRegistryBuilder,
  accessApiRef,
  createFrontendPlugin,
  type AccessApi,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { PlaceholderApiBoundary, placeholderApi } from "@checkstack/frontend-api/host";
import { createRoutes, IaNodes, resolveRoute, testPluginMetadata } from "@checkstack/common";
import { RouteGuard } from "./RouteGuard";

afterEach(() => cleanup());

/** The host's hook-free stub (registered before the auth plugin loads). */
const stub = placeholderApi({
  useGateAccess: () => ({ loading: false, allowed: true }),
} as Partial<AccessApi> as AccessApi);

/** The real AccessApi calls hooks; this one calls two. */
const real = {
  useGateAccess: () => {
    const [allowed] = useState(true);
    React.useMemo(() => allowed, [allowed]);
    return { loading: false, allowed };
  },
} as Partial<AccessApi> as AccessApi;

const denied = {
  useGateAccess: () => ({ loading: false, allowed: false }),
} as Partial<AccessApi> as AccessApi;

function Harness({ api }: { api: AccessApi }) {
  const registry = new ApiRegistryBuilder().register(accessApiRef, api).build();
  return (
    <ApiProvider registry={registry}>
      <PlaceholderApiBoundary>
        <RouteGuard gate={{ signedIn: true }}>
          <p>page</p>
        </RouteGuard>
      </PlaceholderApiBoundary>
    </ApiProvider>
  );
}

describe("RouteGuard", () => {
  it("survives the AccessApi swap from the stub to the real one on a deep link", () => {
    // Regression (UX critic M20): opening /settings/announcements directly
    // logged "change in the order of Hooks called by RouteGuard".
    const errors = spyOn(console, "error");
    const view = render(<Harness api={stub} />);
    act(() => {
      view.rerender(<Harness api={real} />);
    });
    const hookErrors = errors.mock.calls.filter((call) =>
      String(call[0]).includes("order of Hooks") || String(call[0]).includes("more hooks"),
    );
    errors.mockRestore();
    expect(hookErrors).toEqual([]);
    expect(view.getByText("page")).toBeTruthy();
  });

  it("says why a page does not open while access cannot be loaded, and asks again on request", () => {
    let asked = 0;
    const unreachable = {
      useGateAccess: () => ({
        loading: true,
        allowed: false,
        failure: { error: new TypeError("Failed to fetch"), retry: () => (asked += 1) },
      }),
    } as Partial<AccessApi> as AccessApi;
    jest.useFakeTimers();
    try {
      const view = render(<Harness api={unreachable} />);
      act(() => {
        jest.advanceTimersByTime(6000);
      });
      act(() => view.getByRole("button", { name: "Try again now" }).click());
      expect(asked).toBe(1);
      expect(view.queryByText("page")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("titles a refused page with its one h1, and says once who may open it", () => {
    // Regression: a team-only user opening /systems/map directly got an
    // Access denied card and a page with no h1 at all.
    const route = createRoutes({
      plugin: { pluginId: "guard-test" },
      routes: {
        map: {
          path: "/map",
          ia: { parent: IaNodes.explore, label: "System map", icon: "Map" },
        },
      },
    }).routes.map;
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "guard-test" }),
        routes: [
          {
            route,
            element: <p>map</p>,
            gate: { signedIn: true },
          },
        ],
      }),
    );
    try {
      const view = render(
        <MemoryRouter initialEntries={[resolveRoute(route)]}>
          <Harness api={denied} />
        </MemoryRouter>,
      );
      expect(view.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
        "System map",
      ]);
      expect(view.getAllByText("Access denied")).toHaveLength(1);
      expect(view.getAllByText("You need to sign in to open this page. Ask an administrator.")).toHaveLength(1);
    } finally {
      hostPluginRegistry.unregister("guard-test");
    }
  });
});
