import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { ColorPicker } from "./ColorPicker";
import { DurationInput } from "./DurationInput";
import { DropdownMenuSeparator } from "./Menu";
import { Tabs, TabPanel } from "./Tabs";
import { Toggle } from "./Toggle";

describe("accessible names and semantics", () => {
  it("names the DurationInput unit picker, overridable by prop", () => {
    const { getByRole, rerender } = render(
      <DurationInput value={{ minutes: 5 }} onChange={() => {}} />,
    );
    expect(getByRole("combobox", { name: "Duration unit" })).toBeTruthy();
    rerender(
      <DurationInput
        value={{ minutes: 5 }}
        onChange={() => {}}
        unitAriaLabel="Dwell unit"
      />,
    );
    expect(getByRole("combobox", { name: "Dwell unit" })).toBeTruthy();
  });

  it("lets a label name the Toggle through its id", () => {
    const { getByRole } = render(
      <>
        <label htmlFor="flag">Enabled</label>
        <Toggle id="flag" checked onCheckedChange={() => {}} />
      </>,
    );
    expect(getByRole("switch", { name: "Enabled" })).toBeTruthy();
  });

  it("only sets aria-controls on the active tab when its panel is mounted", () => {
    const items = [
      { id: "one", label: "One" },
      { id: "two", label: "Two" },
    ];
    const bare = render(
      <Tabs items={items} activeTab="one" onTabChange={() => {}} />,
    );
    expect(
      bare.getByRole("tab", { name: "One" }).getAttribute("aria-controls"),
    ).toBeNull();
    bare.unmount();

    const withPanel = render(
      <>
        <Tabs items={items} activeTab="one" onTabChange={() => {}} />
        <TabPanel id="one" activeTab="one">
          Body
        </TabPanel>
      </>,
    );
    expect(
      withPanel.getByRole("tab", { name: "One" }).getAttribute("aria-controls"),
    ).toBe("tabpanel-one");
  });

  it("does not nest the native color input inside the swatch button", () => {
    const { getByRole, container } = render(
      <ColorPicker value="#7c3aed" onChange={() => {}} />,
    );
    const button = getByRole("button", { name: "Pick color" });
    expect(button.querySelector("input")).toBeNull();
    expect(container.querySelector('input[type="color"]')).not.toBeNull();
  });

  it("gives the menu separator its separator role", () => {
    const { getByRole } = render(<DropdownMenuSeparator />);
    expect(getByRole("separator")).toBeTruthy();
  });
});
