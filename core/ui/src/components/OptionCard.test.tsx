import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { OptionCard, OptionCardGroup, nextOptionIndex } from "./OptionCard";

afterEach(cleanup);

describe("nextOptionIndex", () => {
  it("moves and wraps with the arrow keys", () => {
    expect(nextOptionIndex({ key: "ArrowDown", current: 0, count: 3 })).toBe(1);
    expect(nextOptionIndex({ key: "ArrowRight", current: 2, count: 3 })).toBe(0);
    expect(nextOptionIndex({ key: "ArrowUp", current: 0, count: 3 })).toBe(2);
    expect(nextOptionIndex({ key: "ArrowLeft", current: 1, count: 3 })).toBe(0);
  });
  it("jumps with Home and End and ignores other keys or an empty group", () => {
    expect(nextOptionIndex({ key: "Home", current: 2, count: 3 })).toBe(0);
    expect(nextOptionIndex({ key: "End", current: 0, count: 3 })).toBe(2);
    expect(nextOptionIndex({ key: "a", current: 0, count: 3 })).toBeUndefined();
    expect(nextOptionIndex({ key: "ArrowDown", current: 0, count: 0 })).toBeUndefined();
  });
});

describe("OptionCardGroup single", () => {
  const view = ({
    value = "b",
    onValueChange = () => {},
  }: { value?: string; onValueChange?: (value: string) => void } = {}) =>
    render(
      <OptionCardGroup ariaLabel="Level" value={value} onValueChange={onValueChange}>
        <OptionCard value="a" title="Minimal" description="Counts only" />
        <OptionCard value="b" title="Standard" />
        <OptionCard value="c" title="Full" disabled disabledReason="Not allowed" />
      </OptionCardGroup>,
    );

  it("is a radiogroup with the selected card checked and the only tab stop", () => {
    const { getByRole } = view();
    expect(getByRole("radiogroup", { name: "Level" })).toBeTruthy();
    const standard = getByRole("radio", { name: /Standard/ });
    expect(standard.getAttribute("aria-checked")).toBe("true");
    expect(standard.getAttribute("tabindex")).toBe("0");
    expect(getByRole("radio", { name: /Minimal/ }).getAttribute("tabindex")).toBe("-1");
  });

  it("selects on click and explains a disabled card", () => {
    const onValueChange = mock((_value: string) => {});
    const { getByRole } = view({ onValueChange });
    fireEvent.click(getByRole("radio", { name: /Minimal/ }));
    expect(onValueChange).toHaveBeenCalledWith("a");
    const disabled = getByRole("radio", { name: /Full/ }) as HTMLButtonElement;
    expect(disabled.disabled).toBe(true);
    expect(disabled.title).toBe("Not allowed");
  });

  it("arrow keys move focus and select the next enabled card", () => {
    const onValueChange = mock((_value: string) => {});
    const { getByRole } = view({ onValueChange });
    const standard = getByRole("radio", { name: /Standard/ });
    standard.focus();
    fireEvent.keyDown(standard, { key: "ArrowDown" });
    // `c` is disabled, so the next enabled card after `b` wraps to `a`.
    expect(onValueChange).toHaveBeenCalledWith("a");
  });

  it("leaves every card focusable while nothing is selected", () => {
    const { getAllByRole } = render(
      <OptionCardGroup ariaLabel="Level" value={null} onValueChange={() => {}}>
        <OptionCard value="a" title="A" />
        <OptionCard value="b" title="B" />
      </OptionCardGroup>,
    );
    expect(getAllByRole("radio").map((card) => card.getAttribute("tabindex"))).toEqual(["0", "0"]);
  });
});

describe("OptionCardGroup toggle", () => {
  it("is a group of pressed toggles and adds or removes values", () => {
    const onValuesChange = mock((_values: string[]) => {});
    const { getByRole } = render(
      <OptionCardGroup ariaLabel="Channels" mode="toggle" values={["a"]} onValuesChange={onValuesChange}>
        <OptionCard value="a" title="Email" />
        <OptionCard value="b" title="Chat" />
      </OptionCardGroup>,
    );
    expect(getByRole("group", { name: "Channels" })).toBeTruthy();
    expect(getByRole("button", { name: /Email/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(getByRole("button", { name: /Chat/ }));
    expect(onValuesChange).toHaveBeenLastCalledWith(["a", "b"]);
    fireEvent.click(getByRole("button", { name: /Email/ }));
    expect(onValuesChange).toHaveBeenLastCalledWith([]);
  });
});
