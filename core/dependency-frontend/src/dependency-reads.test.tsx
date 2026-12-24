import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  CatalogApi,
  catalogAccess,
  type System,
} from "@checkstack/catalog-common";
import { DependencyApi, dependencyAccess } from "@checkstack/dependency-common";
import { SystemDependenciesPanel } from "./components/SystemDependenciesPanel";
import { DependsOnRailSection } from "./components/DependsOnRailSection";

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

// System-hub reads are delegated to the system (`instanceAccess: parent`):
// the backend also needs read on the system, so the reader holds both.
const SYSTEM_READ = catalogAccess.system.read.qualifiedId;
const reader = () =>
  userPersona({
    rules: [dependencyAccess.dependency.read.qualifiedId, SYSTEM_READ],
  });
const nobody = () => userPersona({ rules: [] });

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const failing = () =>
  mockApi(DependencyApi, { listSystemDependencies: backendDown });
const empty = () =>
  mockApi(DependencyApi, {
    listSystemDependencies: async () => ({ dependencies: [] }),
  });
const catalog = () =>
  mockApi(CatalogApi, { listSystems: async () => ({ systems: [system] }) });

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const dependencyCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === DependencyApi.pluginId).length;

describe("System dependencies panel", () => {
  it("shows a failed read as an error, never as 'no recorded dependencies'", async () => {
    const view = await renderPlugin({
      ui: <SystemDependenciesPanel system={system} />,
      as: reader(),
      apis: [failing(), catalog()],
    });
    expect(await view.findByText(/^Could not load the dependencies\./)).toBeTruthy();
    expect(
      view.queryByText("This system has no recorded dependencies."),
    ).toBeNull();
  });

  it("says so for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <SystemDependenciesPanel system={system} />,
      as: reader(),
      apis: [empty(), catalog()],
    });
    expect(
      await view.findByText("This system has no recorded dependencies."),
    ).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <SystemDependenciesPanel system={system} />,
      as: nobody(),
      apis: [empty(), catalog()],
    });
    await settle();
    expect(
      view.queryByText("This system has no recorded dependencies."),
    ).toBeNull();
    expect(dependencyCalls(view.calls)).toBe(0);
  });
});

describe("Depends on rail section", () => {
  it("says a failed read could not be loaded", async () => {
    const view = await renderPlugin({
      ui: <DependsOnRailSection system={system} situation={undefined} />,
      as: reader(),
      apis: [failing(), catalog()],
    });
    expect(
      await view.findByText(/^Could not load the dependencies\./),
    ).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <DependsOnRailSection system={system} situation={undefined} />,
      as: nobody(),
      apis: [empty(), catalog()],
    });
    await settle();
    expect(view.queryByText(/^Could not load the dependencies\./)).toBeNull();
    expect(view.queryByTestId("system-rail-depends-on")).toBeNull();
    expect(dependencyCalls(view.calls)).toBe(0);
  });
});
