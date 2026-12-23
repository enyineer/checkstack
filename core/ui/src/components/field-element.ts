/** The DOM id of a top-level field. */
export function fieldDomId({ idPrefix = "field", key }: { idPrefix?: string; key: string }): string {
  return `${idPrefix}-${key}`;
}

/**
 * The DOM id of the field at a dotted path (`steps.2.url` -> `field-steps[2].url`).
 * A field that draws its own editor may not have one for every path; the
 * jump then falls back to the nearest field around it (`findFieldElement`).
 */
export function fieldIdForPath({ idPrefix, path }: { idPrefix?: string; path: string }): string {
  const [key = "", ...rest] = path.split(".");
  let id = fieldDomId({ idPrefix, key });
  for (const segment of rest) id += /^\d+$/.test(segment) ? `[${segment}]` : `.${segment}`;
  return id;
}

/** One nesting step at the end of a field id: `.child` or `[index]`. */
const LAST_NESTED_SEGMENT = /(?:\.[^.[\]]+|\[\d+\])$/;

/**
 * A field id and the ids of the fields around it, deepest first:
 * `p-a[0].b` -> `p-a[0].b`, `p-a[0]`, `p-a`.
 */
export function fieldIdChain({ id }: { id: string }): string[] {
  const chain = [id];
  let current = id;
  while (LAST_NESTED_SEGMENT.test(current)) {
    current = current.replace(LAST_NESTED_SEGMENT, "");
    chain.push(current);
  }
  return chain;
}

/**
 * The element a jump to `id` lands on: the field itself, else the nearest one
 * around it that is on the page (an input deep inside a list editor may have no
 * element of its own), else the row of the generated form that holds it.
 */
export function findFieldElement({ id }: { id: string }): HTMLElement | undefined {
  for (const candidate of fieldIdChain({ id })) {
    const escaped = CSS.escape(candidate);
    const element =
      document.querySelector<HTMLElement>(`#${escaped}`) ??
      document.querySelector<HTMLElement>(`[data-field="${escaped}"]`);
    if (element) return element;
  }
  return undefined;
}

// Monaco may take its text through a `role="textbox"` element, not a textarea.
const CONTROL = 'input, textarea, select, button, [role="textbox"]';
const FOCUSABLE = `${CONTROL}, [tabindex]`;

/** Scroll a field into view and put the focus in it. */
export function focusField({
  element,
  block = "center",
  behavior = "auto",
}: {
  element: HTMLElement;
  block?: ScrollLogicalPosition;
  behavior?: ScrollBehavior;
}): void {
  element.scrollIntoView({ block, behavior });
  // A group (a list, a nested object) is focusable itself, but its first input
  // is where the person goes on.
  const inner = element.querySelector<HTMLElement>(CONTROL);
  const target = element.matches(CONTROL)
    ? element
    : (inner ?? (element.matches(FOCUSABLE) ? element : undefined));
  target?.focus({ preventScroll: true });
}
