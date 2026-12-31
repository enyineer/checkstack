import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { SatelliteApi, type SatelliteWithStatus } from "@checkstack/satellite-common";
import { EditSatelliteDialog } from "./EditSatelliteDialog";

afterEach(() => cleanup());

function typeInto(el: HTMLInputElement, value: string): void {
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

const satellite: SatelliteWithStatus = {
  id: "sat-1",
  name: "EU West",
  region: "eu-west-1",
  status: "online",
  capabilities: [],
  tags: {},
  strategyReadiness: {},
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

// Regression (fin/14): "Save changes" was offered before anything changed.
describe("EditSatelliteDialog", () => {
  it("saves only once something differs from what is stored", async () => {
    const view = await renderPlugin({
      ui: <EditSatelliteDialog satellite={satellite} onClose={() => {}} onUpdated={() => {}} />,
      apis: [mockApi(SatelliteApi, {})],
    });
    const idle = await view.findByRole("button", { name: "No changes" });
    expect(idle.hasAttribute("disabled")).toBe(true);
    const name = document.querySelector<HTMLInputElement>("#edit-sat-name")!;
    typeInto(name, "EU West 2");
    expect(view.getByRole("button", { name: "Save changes" }).hasAttribute("disabled")).toBe(false);
    typeInto(name, "EU West");
    expect(view.getByRole("button", { name: "No changes" })).toBeTruthy();
  });
});
