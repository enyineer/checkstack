import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { DependencyApi, type Dependency } from "@checkstack/dependency-common";
import { DependencyEditor } from "./DependencyEditor";

afterEach(() => cleanup());

const edge: Dependency = {
  id: "dep-1",
  sourceSystemId: "sys-1",
  targetSystemId: "sys-2",
  impactType: "degraded",
  transitive: false,
  label: null,
  healthCheckRules: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

async function open({ refuse = false }: { refuse?: boolean } = {}) {
  const state = { stored: edge, backendDown: false };
  const view = await renderPlugin({
    ui: <DependencyEditor systemId="sys-1" systemName="Checkout" />,
    as: adminPersona(),
    apis: [
      mockApi(DependencyApi, {
        listSystemDependencies: async () => {
          if (state.backendDown) throw new Error("backend down");
          return { dependencies: [state.stored] };
        },
        updateDependency: async (input) => {
          if (refuse) throw new Error("refused");
          state.stored = {
            ...state.stored,
            impactType: input.impactType ?? state.stored.impactType,
            transitive: input.transitive ?? state.stored.transitive,
          };
          return state.stored;
        },
      }),
    ],
  });
  const edit = async () => fireEvent.click(await view.findByRole("button", { name: /^Edit/ }));
  const indirect = () => view.getByRole("switch");
  const save = () => view.queryByRole("button", { name: "Save changes" });
  const updates = () => view.calls.filter((call) => call.procedure === "updateDependency");
  return { view, state, edit, indirect, save, updates };
}

describe("editing a dependency", () => {
  it("closes once the change is stored", async () => {
    const { edit, indirect, save, updates } = await open();
    await edit();
    fireEvent.click(indirect());
    fireEvent.click(save()!);
    await waitFor(() => expect(save()).toBeNull());
    expect(updates()[0]?.input).toMatchObject({ id: "dep-1", transitive: true });
  });

  it("stays open with the input and says so when the save is refused", async () => {
    const { view, edit, indirect, save, updates } = await open({ refuse: true });
    await edit();
    fireEvent.click(indirect());
    fireEvent.click(save()!);
    await waitFor(() => expect(updates()).toHaveLength(1));
    // As a message seen wherever the page is scrolled, and in the open form.
    await view.findByText("Could not save the dependency: refused");
    expect(view.getByText("refused")).toBeTruthy();
    expect(save()).not.toBeNull();
    expect(indirect().getAttribute("aria-checked")).toBe("true");
  });

  it("starts from what is stored now, not from when the row was first shown", async () => {
    const { view, state, edit, indirect } = await open();
    await view.findByRole("button", { name: /^Edit/ });
    state.stored = { ...edge, transitive: true };
    await act(async () => {
      await view.refetchAll();
    });
    await view.findByText(/Indirect failures count too/);
    await edit();
    expect(indirect().getAttribute("aria-checked")).toBe("true");
  });

  it("keeps an open edit when a refresh of the list fails, and says so", async () => {
    const { view, state, edit, indirect, save } = await open();
    await edit();
    fireEvent.click(indirect());
    state.backendDown = true;
    await act(async () => {
      await view.refetchAll();
    });
    await view.findByText(/Could not refresh the dependencies/);
    expect(save()).not.toBeNull();
    expect(indirect().getAttribute("aria-checked")).toBe("true");
  });
});
