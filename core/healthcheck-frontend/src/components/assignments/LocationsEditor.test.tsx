import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { LocationsEditor } from "./SettingEditors";

afterEach(() => cleanup());

const satellites = [
  { id: "a", name: "Frankfurt" },
  { id: "b", name: "Plain site", unavailableReason: "Browser unavailable: this node has no browser." },
];

describe("LocationsEditor availability", () => {
  it("lists a satellite that cannot run the check with its reason, instead of offering it", () => {
    const view = render(
      <LocationsEditor
        idPrefix="t"
        includeLocal
        satelliteIds={[]}
        satellites={satellites}
        onChange={() => {}}
      />,
    );
    const note = view.getByTestId("location-unavailable-satellites");
    expect(note.textContent).toContain("Plain site is not offered for this check");
    expect(note.textContent).toContain("has no browser");
  });

  it("keeps an already selected unavailable satellite visible as a warning", () => {
    const view = render(
      <LocationsEditor
        idPrefix="t"
        includeLocal
        satelliteIds={["b"]}
        satellites={satellites}
        onChange={() => {}}
      />,
    );
    expect(view.getByTestId("location-unavailable-satellites").textContent).toContain(
      "Plain site is selected but cannot run this check",
    );
  });

  it("disables choosing an unavailable Local, but still lets an existing choice be removed", () => {
    const reason = "Browser unavailable: this node has no browser.";
    const unchecked = render(
      <LocationsEditor
        idPrefix="t"
        includeLocal={false}
        satelliteIds={["a"]}
        satellites={satellites}
        localUnavailableReason={reason}
        onChange={() => {}}
      />,
    );
    const box = unchecked.getByRole("checkbox");
    expect(box.hasAttribute("disabled")).toBe(true);
    expect(unchecked.getByTestId("location-unavailable-local").textContent).toContain("Not available");
    cleanup();

    const checked = render(
      <LocationsEditor
        idPrefix="t"
        includeLocal
        satelliteIds={[]}
        satellites={satellites}
        localUnavailableReason={reason}
        onChange={() => {}}
      />,
    );
    expect(checked.getByRole("checkbox").hasAttribute("disabled")).toBe(false);
    expect(checked.getByTestId("location-unavailable-local").textContent).toContain("will fail here");
  });
});
