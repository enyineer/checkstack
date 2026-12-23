/**
 * Where the keyboard starts when a Sheet opens.
 *
 * A sheet is opened to read or to edit something, so the start is the first
 * FIELD when the sheet begins with one, and the sheet itself otherwise. It is
 * never a button: the first button may be "Delete", and one press of Space or
 * Enter right after opening would run it.
 */

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const FIELD_ROLES = new Set(["combobox", "textbox", "searchbox", "spinbutton"]);
const BUTTON_INPUT_TYPES = new Set(["button", "submit", "reset", "image"]);

function isField(element: HTMLElement): boolean {
  if (FIELD_ROLES.has(element.getAttribute("role") ?? "")) return true;
  if (element instanceof HTMLInputElement) return !BUTTON_INPUT_TYPES.has(element.type);
  return element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement;
}

function isShown(element: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const { display, visibility } = globalThis.getComputedStyle(node);
    if (display === "none" || visibility === "hidden") return false;
  }
  return true;
}

/**
 * The element to focus: the first field of the sheet, if nothing else that
 * takes the keyboard comes before it, or `undefined` for the sheet itself.
 */
export function sheetInitialFocus({ sheet }: { sheet: HTMLElement }): HTMLElement | undefined {
  for (const element of sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)) {
    if (element.tabIndex < 0 || !isShown(element)) continue;
    return isField(element) ? element : undefined;
  }
  return undefined;
}
