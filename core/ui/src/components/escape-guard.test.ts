import { describe, expect, it } from "bun:test";
import { isEscapeOwnedByOpenCombobox } from "./escape-guard";

/**
 * DOM-free on purpose: a `.ts` test must not install happy-dom globals (the
 * test harness only isolates `.tsx` files, and a leaked global `Response`
 * breaks unrelated real-HTTP tests in the same process). A minimal stand-in
 * with `closest` is all the guard needs.
 */
function element(attrs: Record<string, string>): EventTarget {
  const matches = (selector: string) =>
    selector === '[role="combobox"][aria-expanded="true"]' &&
    attrs.role === "combobox" &&
    attrs["aria-expanded"] === "true";
  return { closest: (selector: string) => (matches(selector) ? {} : null) } as unknown as EventTarget;
}

describe("isEscapeOwnedByOpenCombobox", () => {
  it("claims Escape for an expanded combobox", () => {
    expect(isEscapeOwnedByOpenCombobox(element({ role: "combobox", "aria-expanded": "true" }))).toBe(true);
  });

  it("leaves Escape to the dialog otherwise", () => {
    expect(isEscapeOwnedByOpenCombobox(element({ role: "combobox", "aria-expanded": "false" }))).toBe(false);
    expect(isEscapeOwnedByOpenCombobox(element({}))).toBe(false);
    expect(isEscapeOwnedByOpenCombobox(null)).toBe(false);
    expect(isEscapeOwnedByOpenCombobox({} as EventTarget)).toBe(false);
  });
});
