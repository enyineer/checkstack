import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { SatelliteApi } from "@checkstack/satellite-common";
import { CreateSatelliteDialog } from "./CreateSatelliteDialog";

afterEach(() => cleanup());

/**
 * Type into a controlled input with plain DOM events (this package has no
 * direct testing-library dependency). Bun + React quirk: finish with a keyup.
 */
function typeInto(el: HTMLInputElement, value: string): void {
  act(() => {
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

const field = (id: string): HTMLInputElement => {
  const el = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
};

/** Submit the form the way Enter in a field does. */
function submitFormOf(el: HTMLElement): void {
  const form = el.closest("form");
  if (!form) throw new Error("the field is not inside a form");
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

const createCalls = (calls: { pluginId: string; procedure: string }[]) =>
  calls.filter(
    (call) => call.pluginId === SatelliteApi.pluginId && call.procedure === "createSatellite",
  );

describe("CreateSatelliteDialog", () => {
  it("shows what is missing inline instead of creating", async () => {
    const view = await renderPlugin({
      ui: <CreateSatelliteDialog open onOpenChange={() => {}} onCreated={() => {}} />,
      apis: [mockApi(SatelliteApi, {})],
    });
    const add = view.getByRole("button", { name: "Add satellite" });
    expect(add.hasAttribute("disabled")).toBe(false);
    submitFormOf(field("sat-name"));
    await waitFor(() => expect(view.getByText("Enter a name.")).toBeTruthy());
    expect(view.getByText("Enter a region, like eu-west-1.")).toBeTruthy();
    expect(createCalls(view.calls)).toEqual([]);
  });

  it("submits from the form (Enter) and shows a server failure inside the dialog", async () => {
    const view = await renderPlugin({
      ui: <CreateSatelliteDialog open onOpenChange={() => {}} onCreated={() => {}} />,
      apis: [
        mockApi(SatelliteApi, {
          createSatellite: async () => {
            throw new Error("A satellite with this name already exists");
          },
        }),
      ],
    });
    typeInto(field("sat-name"), "EU West");
    typeInto(field("sat-region"), "eu-west-1");
    submitFormOf(field("sat-region"));
    await waitFor(() =>
      expect(view.getByText("A satellite with this name already exists")).toBeTruthy(),
    );
    expect(createCalls(view.calls)).toHaveLength(1);
    // Still the form, not the credentials view.
    expect(view.getByRole("heading", { name: "Add satellite" })).toBeTruthy();
  });
});
