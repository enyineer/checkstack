/**
 * Selection must never change a control's box size.
 *
 * A selection-style control (segmented control, tabs, filter pills, duration
 * presets, stepper titles) marks the selected option with colour, fill, an
 * underline or a border COLOUR - never with a utility that changes the box:
 * font weight (bold text is wider), padding, margin, border WIDTH, text size,
 * an explicit size, gap, tracking or leading. Otherwise the control's width
 * depends on WHICH option is selected, and any wrapping layout around it
 * (a card header, a toolbar) reflows as the user clicks - the Backstage
 * "Links" header jumped between one row and two exactly this way.
 *
 * {@link sizeAffectingClassDiff} is the guard the regression tests use: it
 * returns the size-affecting utilities that one state's class list has and the
 * other lacks, so a test can assert the difference is empty.
 */

const SIZE_AFFECTING_PATTERNS: readonly RegExp[] = [
  // Font weight: a heavier weight renders wider glyphs.
  /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/,
  // Text size.
  /^text-(xs|sm|base|lg|xl|[2-9]xl|\[\d[^\]]*\])$/,
  // Padding and margin (any side, including logical start/end).
  /^-?[pm][xytrblse]?-/,
  // Border WIDTH (`border`, `border-2`, `border-b-2`, `border-l`); a border
  // COLOUR (`border-link`, `border-transparent`) is fine.
  /^border(-[xytrblse])?(-(\d+|\[[^\]]+\]))?$/,
  // Explicit sizes.
  /^(w|h|size|min-w|min-h|max-w|max-h)-/,
  // Spacing between children and text metrics.
  /^(gap|gap-x|gap-y|tracking|leading)-/,
];

/** The utility without its variant prefixes (`hover:md:font-bold` -> `font-bold`). */
function baseUtility(token: string): string {
  return token.split(":").at(-1) ?? token;
}

/** Does this utility class change the size of the box it is applied to? */
export function isSizeAffectingUtility(token: string): boolean {
  const base = baseUtility(token).replace(/^!/, "");
  return SIZE_AFFECTING_PATTERNS.some((pattern) => pattern.test(base));
}

/**
 * The size-affecting utilities present in exactly one of the two class lists
 * (sorted). Empty means switching between the two states cannot change the
 * element's box size through its own classes.
 */
export function sizeAffectingClassDiff({
  selected,
  unselected,
}: {
  selected: string;
  unselected: string;
}): string[] {
  const a = new Set(selected.split(/\s+/).filter(Boolean));
  const b = new Set(unselected.split(/\s+/).filter(Boolean));
  const onlyInOne = [
    ...[...a].filter((token) => !b.has(token)),
    ...[...b].filter((token) => !a.has(token)),
  ];
  return onlyInOne.filter((token) => isSizeAffectingUtility(token)).toSorted();
}
