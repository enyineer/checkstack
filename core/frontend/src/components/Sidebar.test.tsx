import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import {
  IaNodes,
  PUBLIC_GATE,
  createRoutes,
  type GatePrincipal,
  type RouteDefinition,
  testPluginMetadata,
  NO_TEAM_GRANTS,
} from "@checkstack/common";
import {
  ApiProvider,
  ApiRegistryBuilder,
  accessApiRef,
  type AccessApi,
  type FrontendPlugin,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { disclosureContract } from "@checkstack/test-utils-frontend";

// The sidebar reads the caller's principal through auth-frontend's query
// layer; this test is about the group toggles, so it gets a signed-in caller.
mock.module("@checkstack/auth-frontend", () => ({
  useGatePrincipal: () => ({ loading: false, principal }),
}));
const { DockedNavList } = await import("./Sidebar");

/**
 * The docked sidebar's group toggles: every group with children shows a
 * chevron (the ACTIVE one too), the trigger is a real disclosure
 * (`aria-expanded` / `aria-controls`), and the active group can be folded.
 */

const principal: GatePrincipal = {
  isAuthenticated: true,
  accessRules: [],
  isInAnyTeam: false,
  managesAnyTeam: false,
  teamGrants: NO_TEAM_GRANTS,
};

function accessApi(): AccessApi {
  const allowed = () => ({ loading: false, allowed: true });
  return {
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
  };
}

function pluginOf({
  pluginId,
  routes,
}: {
  pluginId: string;
  routes: RouteDefinition[];
}): FrontendPlugin {
  return {
    metadata: testPluginMetadata({ pluginId }),
    routes: routes.map((route) => ({
      route,
      gate: PUBLIC_GATE,
      element: null,
    })),
  };
}

function registerNav(): void {
  const incidents = createRoutes({
    plugin: { pluginId: "incident" },
    mount: "/incidents",
    routes: {
      overview: {
        path: "/",
        ia: {
          parent: IaNodes.incidents,
          label: "Incidents",
          icon: "CircleExclamationPoint",
        },
      },
      history: {
        path: "/history",
        ia: {
          parent: IaNodes.incidents,
          label: "Incident history",
          icon: "Boxes",
        },
      },
    },
  });
  const systems = createRoutes({
    plugin: { pluginId: "catalog" },
    mount: "/systems",
    routes: {
      overview: {
        path: "/",
        ia: { parent: IaNodes.systems, label: "Systems", icon: "Server" },
      },
      groups: {
        path: "/groups",
        ia: { parent: IaNodes.systems, label: "System groups", icon: "Boxes" },
      },
    },
  });
  hostPluginRegistry.register(
    pluginOf({ pluginId: "incident", routes: Object.values(incidents.routes) }),
  );
  hostPluginRegistry.register(
    pluginOf({ pluginId: "catalog", routes: Object.values(systems.routes) }),
  );
}

function sidebar({ at }: { at: string }): React.ReactElement {
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, accessApi())
    .build();
  return (
    <ApiProvider registry={registry}>
      <MemoryRouter initialEntries={[at]}>
        <DockedNavList />
      </MemoryRouter>
    </ApiProvider>
  );
}

beforeEach(() => {
  hostPluginRegistry.reset();
  globalThis.localStorage?.clear();
  registerNav();
});
afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
});

describe("DockedNavList group toggles", () => {
  it("shows a chevron on the active group and on the others", () => {
    const view = render(sidebar({ at: "/incidents/history" }));
    const active = view.getByRole("button", { name: "Collapse Incidents" });
    expect(active.getAttribute("aria-expanded")).toBe("true");
    const other = view.getByRole("button", { name: "Expand Systems" });
    expect(other.getAttribute("aria-expanded")).toBe("false");
    // The chevron icon is drawn inside both triggers.
    expect(active.querySelector("svg")).not.toBeNull();
    expect(other.querySelector("svg")).not.toBeNull();
  });

  it("folds and re-opens the active group", () => {
    const view = render(sidebar({ at: "/incidents/history" }));
    expect(view.getByRole("link", { name: "Incident history" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Collapse Incidents" }));
    const toggle = view.getByRole("button", { name: "Expand Incidents" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(view.queryByRole("link", { name: "Incident history" })).toBeNull();
    fireEvent.click(toggle);
    expect(view.getByRole("link", { name: "Incident history" })).toBeTruthy();
  });

  it("opens another group by hand without touching the active one", () => {
    const view = render(sidebar({ at: "/incidents/history" }));
    fireEvent.click(view.getByRole("button", { name: "Expand Systems" }));
    expect(view.getByRole("link", { name: "System groups" })).toBeTruthy();
    expect(view.getByRole("link", { name: "Incident history" })).toBeTruthy();
  });

  it("points aria-controls at the group's children", () => {
    const view = render(sidebar({ at: "/incidents/history" }));
    const toggle = view.getByRole("button", { name: "Collapse Incidents" });
    const panelId = toggle.getAttribute("aria-controls") ?? "";
    // eslint-disable-next-line unicorn/prefer-query-selector -- useId ids contain ":"
    const panel = document.getElementById(panelId);
    expect(panel).not.toBeNull();
    expect(
      panel?.contains(view.getByRole("link", { name: "Incident history" })),
    ).toBe(true);
  });
});

describe("DockedNavList disclosure contract", () => {
  beforeEach(() => {
    hostPluginRegistry.reset();
    registerNav();
  });
  disclosureContract({
    name: "active sidebar group",
    render: () => sidebar({ at: "/incidents/history" }),
    trigger: ({ container }) =>
      container.querySelector<HTMLElement>(
        "button[aria-label$='Incidents']",
      ) as HTMLElement,
  });
  disclosureContract({
    name: "inactive sidebar group",
    render: () => sidebar({ at: "/incidents/history" }),
    trigger: ({ container }) =>
      container.querySelector<HTMLElement>(
        "button[aria-label$='Systems']",
      ) as HTMLElement,
  });
});
