/** The elements that carry their own click meaning inside a clickable row/card. */
export const OWN_CONTROL_SELECTOR =
  "a, button, input, select, textarea, label, summary, [role='button'], [role='menuitem'], [role='checkbox'], [role='switch'], [role='tab'], [role='link'], [data-own-control]";

/**
 * True when `event.target` is (inside) a control with its own meaning - a
 * link, a button, a field - that sits INSIDE the row/card whose handler is
 * running. A click or key on such a control must not also trigger the
 * container's action (open the row, navigate): the container acts only from
 * its own empty space. The container itself never counts, so a card that is
 * `role="button"` still activates from its own surface. A target OUTSIDE the
 * container's DOM (a portal'd menu, whose events still bubble through React)
 * counts as someone else's control.
 */
export function isOwnControl({
  event,
}: {
  event: {
    target: EventTarget | null;
    currentTarget: EventTarget | null;
  };
}): boolean {
  const { target, currentTarget } = event;
  if (!(target instanceof Element)) return false;
  if (!(currentTarget instanceof Node)) {
    return target.closest(OWN_CONTROL_SELECTOR) !== null;
  }
  // React bubbles events out of portals (a menu, a popover): content that is
  // not in the container's DOM belongs to someone else's control.
  if (!currentTarget.contains(target)) return true;
  for (
    let element: Element | null = target;
    element !== null && element !== currentTarget;
    element = element.parentElement
  ) {
    if (element.matches(OWN_CONTROL_SELECTOR)) return true;
  }
  return false;
}
