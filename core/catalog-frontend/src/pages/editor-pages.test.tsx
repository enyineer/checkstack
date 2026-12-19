import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { act, fireEvent, waitFor } from "@testing-library/react";
import {
  adminPersona,
  cleanup,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import {
  CatalogApi,
  type Environment,
  type System,
} from "@checkstack/catalog-common";
import { SystemCreatePage } from "./SystemCreatePage";
import { EnvironmentEditorPage } from "./EnvironmentEditorPage";
import { SystemSettingsTab } from "../components/system-hub/SystemSettingsTab";

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: "Takes payments",
  metadata: { baseUrl: "https://checkout.example.com" },
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const environment: Environment = {
  id: "env-1",
  name: "Production",
  description: "Live traffic",
  metadata: { region: "eu" },
  systemIds: ["sys-1", "sys-2"],
  isDefault: false,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

/** Shows where the editor navigated to. */
const Landing: React.FC = () => {
  const location = useLocation();
  return <p data-testid="landed">{`${location.pathname}${location.search}`}</p>;
};

/** Mount `page` at `path` (entered as `entry`), with every other path a landing probe. */
const routed = ({
  path,
  entry,
  page,
}: {
  path: string;
  entry: string;
  page: React.ReactNode;
}) => (
  <Routes>
    <Route path="/" element={<Navigate to={entry} replace />} />
    <Route path={path} element={page} />
    <Route path="*" element={<Landing />} />
  </Routes>
);

const calls = ({
  view,
  procedure,
}: {
  view: { calls: { pluginId: string; procedure: string; input: unknown }[] };
  procedure: string;
}) =>
  view.calls.filter(
    (call) => call.pluginId === CatalogApi.pluginId && call.procedure === procedure,
  );

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/**
 * Type into a controlled input. Under Bun, react-dom is evaluated before the
 * test setup registers happy-dom, so React detects a value change on keyup:
 * focus first and finish with a keyup (as in CreateUserDialog.test.tsx).
 */
function typeInto({ element, value }: { element: HTMLElement; value: string }): void {
  act(() => {
    element.focus();
    fireEvent.focusIn(element);
  });
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}

describe("New system page", () => {
  it("renders the create editor with its sections", async () => {
    const view = await renderPlugin({
      ui: routed({ path: "/systems/new", entry: "/systems/new", page: <SystemCreatePage /> }),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, {})],
    });
    expect(await view.findByRole("heading", { name: "New system" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Basics" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Custom fields" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Ownership" })).toBeTruthy();
    expect(view.getByText("One system, many environments")).toBeTruthy();
  });

  it("a missing name blocks the save: Save jumps to it instead of creating", async () => {
    const view = await renderPlugin({
      ui: routed({ path: "/systems/new", entry: "/systems/new", page: <SystemCreatePage /> }),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, { createSystem: async () => system })],
    });
    await view.findByRole("heading", { name: "New system" });
    // An untouched form lists no blocker; Save lists it and jumps to it.
    expect(view.queryAllByText("Enter a name.")).toHaveLength(0);
    fireEvent.click(view.getByRole("button", { name: "Add system" }));
    await settle();
    expect(view.getAllByText("Enter a name.").length).toBeGreaterThan(0);
    expect(calls({ view, procedure: "createSystem" })).toEqual([]);
    expect(view.getByLabelText(/^Name/).getAttribute("aria-invalid")).toBe("true");
  });

  it("a valid save creates the system and returns to the management list", async () => {
    const view = await renderPlugin({
      ui: routed({ path: "/systems/new", entry: "/systems/new", page: <SystemCreatePage /> }),
      as: adminPersona(),
      apis: [
        mockApi(CatalogApi, {
          createSystem: async () => ({ ...system, id: "sys-new", name: "Payments" }),
        }),
      ],
    });
    await view.findByRole("heading", { name: "New system" });
    typeInto({ element: view.getByLabelText(/^Name/), value: " Payments " });
    fireEvent.click(view.getByRole("button", { name: "Add system" }));
    await waitFor(() =>
      expect(view.getByTestId("landed").textContent).toBe(
        "/systems?configure=1&created=sys-new",
      ),
    );
    expect(calls({ view, procedure: "createSystem" })[0]?.input).toEqual({
      name: "Payments",
      metadata: {},
    });
  });

  it("a clone is seeded from the source with a suffixed name", async () => {
    const view = await renderPlugin({
      ui: routed({
        path: "/systems/new",
        entry: "/systems/new?cloneFrom=sys-1",
        page: <SystemCreatePage />,
      }),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, { getSystem: async () => system })],
    });
    expect(await view.findByRole("heading", { name: "Clone system" })).toBeTruthy();
    expect((view.getByLabelText(/^Name/) as HTMLInputElement).value).toBe(
      "Checkout (copy)",
    );
    expect(view.getByText("Cloned from Checkout")).toBeTruthy();
    expect(view.getByText("{{ system.metadata.baseUrl }}")).toBeTruthy();
  });

  it("a failed clone source shows the error, not an empty form", async () => {
    const view = await renderPlugin({
      ui: routed({
        path: "/systems/new",
        entry: "/systems/new?cloneFrom=sys-1",
        page: <SystemCreatePage />,
      }),
      as: adminPersona(),
      apis: [
        mockApi(CatalogApi, {
          getSystem: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText(/Could not load/)).toBeTruthy();
    expect(view.queryByLabelText(/^Name/)).toBeNull();
  });
});

describe("Environment editor page", () => {
  it("renders the create editor", async () => {
    const view = await renderPlugin({
      ui: routed({
        path: "/systems/environments/new",
        entry: "/systems/environments/new",
        page: <EnvironmentEditorPage />,
      }),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, {})],
    });
    expect(await view.findByRole("heading", { name: "New environment" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Ownership" })).toBeTruthy();
  });

  it("a missing name blocks the create", async () => {
    const view = await renderPlugin({
      ui: routed({
        path: "/systems/environments/new",
        entry: "/systems/environments/new",
        page: <EnvironmentEditorPage />,
      }),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, { createEnvironment: async () => environment })],
    });
    await view.findByRole("heading", { name: "New environment" });
    fireEvent.click(view.getByRole("button", { name: "Add environment" }));
    await settle();
    expect(calls({ view, procedure: "createEnvironment" })).toEqual([]);
  });

  it("edits an environment: seeds the stored values, saves and returns to the list", async () => {
    const view = await renderPlugin({
      ui: routed({
        path: "/systems/environments/:environmentId",
        entry: "/systems/environments/env-1",
        page: <EnvironmentEditorPage />,
      }),
      as: adminPersona(),
      apis: [
        mockApi(CatalogApi, {
          getEnvironment: async () => environment,
          updateEnvironment: async () => environment,
        }),
      ],
    });
    const name = (await view.findByLabelText(/^Name/)) as HTMLInputElement;
    expect(name.value).toBe("Production");
    expect(view.getByRole("heading", { name: "Team access" })).toBeTruthy();
    typeInto({ element: name, value: "Prod" });
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(view.getByTestId("landed").textContent).toBe("/systems/environments"),
    );
    expect(calls({ view, procedure: "updateEnvironment" })[0]?.input).toEqual({
      environmentId: "env-1",
      data: { name: "Prod", description: "Live traffic", metadata: { region: "eu" } },
    });
  });

  it("shows a not-found state for a missing environment", async () => {
    const view = await renderPlugin({
      ui: routed({
        path: "/systems/environments/:environmentId",
        entry: "/systems/environments/env-x",
        page: <EnvironmentEditorPage />,
      }),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, { getEnvironment: async () => null })],
    });
    expect(
      await view.findByText("This environment doesn't exist or has been removed."),
    ).toBeTruthy();
  });
});

const signedOut = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false }),
});

describe("System settings tab (the system editor)", () => {
  const settingsApis = (overrides: Record<string, (input: unknown) => Promise<unknown>>) =>
    mockApi(CatalogApi, {
      listSystemContacts: async () => [],
      listSystemLinks: async () => [],
      listSystemGroups: async () => [],
      ...overrides,
    });

  it("edits the name inline and saves it with one Save", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemSettingsTab
          system={system}
          canManageSystem
          isGitOpsLocked={false}
          lockBanner={undefined}
        />
      ),
      as: adminPersona(),
      overrides: [signedOut],
      apis: [settingsApis({ updateSystem: async () => system })],
    });
    const name = (await view.findByLabelText(/^Name/)) as HTMLInputElement;
    expect(name.value).toBe("Checkout");
    // No save bar until something changed.
    expect(view.queryByRole("button", { name: "Save changes" })).toBeNull();
    typeInto({ element: name, value: "Checkout API" });
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(calls({ view, procedure: "updateSystem" })[0]?.input).toEqual({
        id: "sys-1",
        data: {
          name: "Checkout API",
          description: "Takes payments",
          metadata: { baseUrl: "https://checkout.example.com" },
        },
      }),
    );
  });

  it("an emptied name blocks the save", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemSettingsTab
          system={system}
          canManageSystem
          isGitOpsLocked={false}
          lockBanner={undefined}
        />
      ),
      as: adminPersona(),
      overrides: [signedOut],
      apis: [settingsApis({ updateSystem: async () => system })],
    });
    const name = await view.findByLabelText(/^Name/);
    typeInto({ element: name, value: "" });
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await settle();
    expect(calls({ view, procedure: "updateSystem" })).toEqual([]);
    expect(name.getAttribute("aria-invalid")).toBe("true");
  });

  it("a reader sees the About read-only", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemSettingsTab
          system={system}
          canManageSystem={false}
          isGitOpsLocked={false}
          lockBanner={undefined}
        />
      ),
      as: userPersona({ rules: [] }),
      overrides: [signedOut],
      apis: [settingsApis({})],
    });
    expect(await view.findByText("Takes payments")).toBeTruthy();
    expect(view.queryByLabelText(/^Name/)).toBeNull();
  });
});
