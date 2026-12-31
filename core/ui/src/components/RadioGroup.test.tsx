import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { RadioGroup, RadioGroupItem } from "./RadioGroup";

afterEach(cleanup);

function setup({
  value = "a",
  onValueChange = () => {},
}: { value?: string; onValueChange?: (value: string) => void } = {}) {
  return render(
    <RadioGroup value={value} onValueChange={onValueChange} ariaLabel="Visibility">
      <RadioGroupItem value="a" label="Private" description="Only you" />
      <RadioGroupItem value="b" label="Team" />
      <RadioGroupItem value="c" label="Public" disabled />
    </RadioGroup>,
  );
}

describe("RadioGroup", () => {
  it("is a named radiogroup of native radios sharing one name", () => {
    const { getByRole, getAllByRole } = setup();
    expect(getByRole("radiogroup", { name: "Visibility" })).toBeTruthy();
    const radios = getAllByRole("radio") as HTMLInputElement[];
    expect(radios).toHaveLength(3);
    expect(new Set(radios.map((radio) => radio.name)).size).toBe(1);
    expect(radios.map((radio) => radio.checked)).toEqual([true, false, false]);
  });

  it("names each radio by its label and links the description", () => {
    const { getByRole } = setup();
    const radio = getByRole("radio", { name: "Private" });
    const describedBy = radio.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)?.textContent).toBe("Only you");
  });

  it("reports the chosen value and respects a disabled item", () => {
    const onValueChange = mock((_value: string) => {});
    const { getByRole } = setup({ onValueChange });
    fireEvent.click(getByRole("radio", { name: "Team" }));
    expect(onValueChange).toHaveBeenCalledWith("b");
    expect((getByRole("radio", { name: "Public" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("refuses an item outside a group", () => {
    const silence = console.error;
    console.error = () => {};
    expect(() => render(<RadioGroupItem value="x" label="X" />)).toThrow();
    console.error = silence;
  });
});
