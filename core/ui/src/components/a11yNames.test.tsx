import "@checkstack/test-dom-setup";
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
      <DurationInput value={{ minutes: 5 }} onValueChange={() => {}} />,
    );
    expect(getByRole("combobox", { name: "Duration unit" })).toBeTruthy();
    rerender(
      <DurationInput
        value={{ minutes: 5 }}
        onValueChange={() => {}}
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
      <Tabs items={items} value="one" onValueChange={() => {}} />,
    );
    expect(
      bare.getByRole("tab", { name: "One" }).getAttribute("aria-controls"),
    ).toBeNull();
    bare.unmount();

    const withPanel = render(
      <>
        <Tabs items={items} value="one" onValueChange={() => {}} />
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
      <ColorPicker value="#7c3aed" onValueChange={() => {}} />,
    );
    const button = getByRole("button", { name: "Pick color" });
    expect(button.querySelector("input")).toBeNull();
    expect(container.querySelector('input[type="color"]')).not.toBeNull();
  });

  it("shows no color while none is chosen (DEF-32)", () => {
    const swatch = (value: string) =>
      render(<ColorPicker value={value} onValueChange={() => {}} />)
        .container.querySelector<HTMLElement>("button")?.style.backgroundColor;
    expect(swatch("")).toBe("");
    expect(swatch("#7c3aed")).not.toBe("");
    expect(swatch("abc")).toBe(swatch("#aabbcc"));
  });

  it("gives the menu separator its separator role", () => {
    const { getByRole } = render(<DropdownMenuSeparator />);
    expect(getByRole("separator")).toBeTruthy();
  });
});
