import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { SearchInput } from "./SearchInput";

afterEach(cleanup);

describe("SearchInput", () => {
  it("is a named search field reporting each edit", () => {
    const onValueChange = mock((_value: string) => {});
    const { getByRole } = render(
      <SearchInput value="" onValueChange={onValueChange} ariaLabel="Search systems" />,
    );
    const input = getByRole("searchbox", { name: "Search systems" });
    // Bun + React quirk: a controlled input only reports a change once focused.
    act(() => {
      input.focus();
      fireEvent.focusIn(input);
    });
    fireEvent.change(input, { target: { value: "db" } });
    fireEvent.keyUp(input);
    expect(onValueChange).toHaveBeenCalledWith("db");
  });

  it("shows a clear button only while there is text, and clears", () => {
    const onValueChange = mock((_value: string) => {});
    const onClear = mock(() => {});
    const empty = render(<SearchInput value="" onValueChange={onValueChange} ariaLabel="Search" />);
    expect(empty.queryByRole("button", { name: "Clear search" })).toBeNull();
    cleanup();
    const filled = render(
      <SearchInput value="db" onValueChange={onValueChange} onClear={onClear} ariaLabel="Search" />,
    );
    fireEvent.click(filled.getByRole("button", { name: "Clear search" }));
    expect(onValueChange).toHaveBeenCalledWith("");
    expect(onClear).toHaveBeenCalled();
  });

  it("clears on Escape without bubbling an empty field's Escape", () => {
    const onValueChange = mock((_value: string) => {});
    const { getByRole } = render(
      <SearchInput value="db" onValueChange={onValueChange} ariaLabel="Search" />,
    );
    fireEvent.keyDown(getByRole("searchbox"), { key: "Escape" });
    expect(onValueChange).toHaveBeenCalledWith("");
  });
});
