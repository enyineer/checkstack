import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { SuggestInput } from "./SuggestInput";

afterEach(cleanup);

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const Demo: React.FC<{ initial?: string }> = ({ initial = "" }) => {
  const [value, setValue] = useState(initial);
  return (
    <SuggestInput
      aria-label="Header"
      value={value}
      onValueChange={setValue}
      suggestions={["Accept", "Authorization", "Content-Type"]}
    />
  );
};

describe("SuggestInput", () => {
  it("is a combobox input without a native datalist", () => {
    const { container, getByRole } = render(<Demo />);
    expect(getByRole("combobox").tagName).toBe("INPUT");
    expect(container.querySelector("datalist")).toBeNull();
    expect(container.querySelector("[list]")).toBeNull();
  });

  it("offers matching suggestions while typing and picks one with the keyboard", () => {
    const { getByRole, getAllByRole } = render(<Demo />);
    const input = getByRole("combobox") as HTMLInputElement;
    typeInto(input, "au");
    const options = getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Authorization"]);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("Authorization");
  });

  it("keeps free text that is not a suggestion", () => {
    const { getByRole, queryAllByRole } = render(<Demo />);
    const input = getByRole("combobox") as HTMLInputElement;
    typeInto(input, "X-Custom");
    expect(input.value).toBe("X-Custom");
    expect(queryAllByRole("option")).toHaveLength(0);
  });
});
