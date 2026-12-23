/** One pair of interactive elements that offer the same action twice. */
export interface DuplicateAction {
  /** Why they are duplicates. */
  kind: "name" | "href";
  /** The shared accessible name or href. */
  value: string;
  /** The landmark they share (`main`, `section`, `tr`, `li`, `dialog`). */
  landmark: string;
}

/**
 * Finds interactive elements that offer the SAME action twice inside one
 * landmark: within each landmark (`main`, `section`, `tr`, `li`,
 * `[role=dialog]`) no two links/buttons may share an accessible name OR an
 * href. An element belongs to its NEAREST landmark, so a card inside a
 * section is compared with its section-mates, not with the whole page.
 * A page header "Create X" next to an empty state "Create X" is the bug
 * this catches; so is a row with an `INC-1` link and an "Open INC-1" button
 * to the same URL.
 *
 * SELF-CONTAINED on purpose (no imports, no closures): Playwright serializes
 * it into the page (`page.evaluate(findDuplicateActions, scope)`), and the
 * unit-test helper {@link expectNoDuplicateActions} calls the very same
 * function, so the two lanes can never disagree.
 */
export function findDuplicateActions(
  root: Element | Document,
): DuplicateAction[] {
  const LANDMARK = "main, section, tr, li, [role='dialog']";
  const INTERACTIVE =
    "a[href], button, [role='button'], [role='link'], [role='menuitem']";
  // The helpers stay INSIDE: Playwright serializes this function into the
  // page, so it must not close over anything.
  /* eslint-disable unicorn/consistent-function-scoping, unicorn/prefer-query-selector --
     serialized into the page; useId ids contain ":" which querySelector rejects */
  const normalize = (text: string): string =>
    text.replaceAll(/\s+/g, " ").trim().toLowerCase();
  const doc = root instanceof Document ? root : root.ownerDocument;
  const nameOf = (element: Element): string => {
    const label = element.getAttribute("aria-label");
    if (label) return normalize(label);
    const labelledBy = element.getAttribute("aria-labelledby");
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => doc.getElementById(id)?.textContent ?? "")
        .join(" ");
      if (normalize(text)) return normalize(text);
    }
    // sr-only prefixes ("Expand ") are part of the name, so textContent it is.
    const text = normalize(element.textContent ?? "");
    return text || normalize(element.getAttribute("title") ?? "");
  };
  const hidden = (element: Element): boolean =>
    element.closest("[hidden], [aria-hidden='true'], [inert]") !== null ||
    element.hasAttribute("disabled") ||
    element.getAttribute("aria-disabled") === "true";
  /* eslint-enable unicorn/consistent-function-scoping, unicorn/prefer-query-selector */
  const landmarkName = (element: Element): string =>
    element.getAttribute("role") === "dialog"
      ? "dialog"
      : element.matches(LANDMARK)
        ? element.tagName.toLowerCase()
        : "page";

  const scope = root instanceof Document ? root.documentElement : root;
  const groups = new Map<Element, Element[]>();
  for (const element of scope.querySelectorAll(INTERACTIVE)) {
    if (hidden(element)) continue;
    // The nearest landmark; a page with none (a unit-test mount) is one scope.
    const landmark = element.parentElement?.closest(LANDMARK) ?? scope;
    const bucket = groups.get(landmark) ?? [];
    bucket.push(element);
    groups.set(landmark, bucket);
  }

  const found: DuplicateAction[] = [];
  for (const [landmark, elements] of groups) {
    const names = new Map<string, number>();
    const hrefs = new Map<string, number>();
    for (const element of elements) {
      const name = nameOf(element);
      if (name) names.set(name, (names.get(name) ?? 0) + 1);
      const href = element.getAttribute("href");
      if (href && href !== "#") hrefs.set(href, (hrefs.get(href) ?? 0) + 1);
    }
    for (const [value, count] of names) {
      if (count > 1) {
        found.push({ kind: "name", value, landmark: landmarkName(landmark) });
      }
    }
    for (const [value, count] of hrefs) {
      if (count > 1) {
        found.push({ kind: "href", value, landmark: landmarkName(landmark) });
      }
    }
  }
  return found;
}

/**
 * Fails when `container` offers the same action twice inside one landmark
 * (see {@link findDuplicateActions}). Run it in the unit test of every page
 * that renders an empty state next to header actions.
 */
export function expectNoDuplicateActions(container: Element): void {
  const duplicates = findDuplicateActions(container);
  if (duplicates.length > 0) {
    throw new Error(
      `Duplicate actions: ${duplicates
        .map((d) => `${d.kind} "${d.value}" twice in <${d.landmark}>`)
        .join("; ")}`,
    );
  }
}
