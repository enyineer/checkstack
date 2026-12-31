const FIELD_ELEMENT_IDS = { name: "name", runAs: "runAs" } as const;

/** Scroll to a field of the page and focus it. Returns the focused element. */
export function focusBlocker({
  field,
  root = document,
}: {
  field: keyof typeof FIELD_ELEMENT_IDS;
  root?: ParentNode;
}): HTMLElement | undefined {
  const element = root.querySelector(`#${FIELD_ELEMENT_IDS[field]}`);
  if (!(element instanceof HTMLElement)) return undefined;
  element.scrollIntoView?.({ block: "center" });
  element.focus();
  return element;
}
