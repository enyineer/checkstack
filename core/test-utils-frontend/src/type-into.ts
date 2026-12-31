import { act, fireEvent } from "@testing-library/react";

/**
 * Type into a text field the way a user does: focus it, change its value,
 * release the key.
 *
 * Use it instead of a bare `fireEvent.change`: under `bun test` React does not
 * see the change of a controlled input until the next key event, so the field
 * shows the text while the component still holds the old value, and a form then
 * reports "required" for a field that is visibly filled in.
 *
 * @example
 * import { screen } from "@testing-library/react";
 *
 * typeInto({ element: screen.getByLabelText(/^Name/), value: "First item" });
 */
export function typeInto({
  element,
  value,
}: {
  element: HTMLElement;
  value: string;
}): void {
  act(() => {
    element.focus();
    fireEvent.focusIn(element);
  });
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}
