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
    const add = view.getByRole("button", { name: "Create satellite" });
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
    expect(view.getByRole("heading", { name: "New satellite" })).toBeTruthy();
  });

  it("switches the generated command between the standard and the browser image", async () => {
    const view = await renderPlugin({
      ui: <CreateSatelliteDialog open onOpenChange={() => {}} onCreated={() => {}} />,
      apis: [
        mockApi(SatelliteApi, {
          createSatellite: async () => ({
            satellite: {
              id: "11111111-1111-4111-8111-111111111111",
              name: "EU West",
              region: "eu-west-1",
              tags: {},
              capabilities: [],
              strategyReadiness: {},
              createdAt: new Date(),
              status: "offline" as const,
            },
            token: "secret-token",
            imageTag: "1.0.0-rc.18",
          }),
        }),
      ],
    });
    typeInto(field("sat-name"), "EU West");
    typeInto(field("sat-region"), "eu-west-1");
    submitFormOf(field("sat-region"));
    const command = () => document.querySelector("pre")?.textContent ?? "";
    expect(await view.findByRole("heading", { name: "Copy your satellite token now" })).toBeTruthy();
    // No command until the address is one: a broken command is never offered.
    typeInto(field("satellite-core-url"), "checkstack.example.com");
    expect(document.querySelector("pre")).toBeNull();
    expect(view.getByText(/Enter an address that starts with https/)).toBeTruthy();
    // Another network may reach Checkstack at another address, so it can be changed.
    typeInto(field("satellite-core-url"), "https://checkstack.example.com/");
    await waitFor(() => expect(command()).toContain("checkstack-satellite:1.0.0-rc.18"));
    expect(command()).not.toContain("checkstack-satellite-browser");

    // Everything is filled in: the address, the client ID and the token.
    expect(command()).toContain("CHECKSTACK_SATELLITE_TOKEN='secret-token'");
    expect(command()).toContain("CHECKSTACK_SATELLITE_CLIENT_ID='11111111-1111-4111-8111-111111111111'");
    expect(command()).toContain("CHECKSTACK_CORE_URL='https://checkstack.example.com'");
    expect(command()).not.toMatch(/<[^>]*>/);
    // A new satellite has no old container to remove.
    expect(command()).not.toContain("docker rm");

    act(() => view.getByRole("radio", { name: "With browser" }).click());
    await waitFor(() => expect(command()).toContain("checkstack-satellite-browser:1.0.0-rc.18"));
    expect(command()).not.toContain("checkstack-satellite:1.0.0-rc.18");
    expect(view.getByTestId("sat-image-description").textContent).toContain("Chromium");

    act(() => view.getByRole("radio", { name: "Standard" }).click());
    await waitFor(() => expect(command()).not.toContain("-browser"));
  });
});
