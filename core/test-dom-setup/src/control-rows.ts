/**
 * Runs INSIDE the page (`page.evaluate(misalignedControlRows)`), so it may use
 * nothing from this module.
 *
 * Controls side by side in one row (search box, select, button group, switch,
 * button) sit on one line: their middles are at the same height. Returns a
 * sentence per pair that is not, naming both controls and the offset.
 */
export function misalignedControlRows(): string[] {
  /** The middles of two controls may differ by a rounding. */
  const TOLERANCE_PX = 1;
  /** Taller than one line: a text area, a list, a card. Not part of a row of controls. */
  const ONE_LINE_PX = 48;
  /** A child of the row that holds more than a label and its control is a block of its own. */
  const BLOCK_PX = 80;
  const FIELDS =
    'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), [role="combobox"], [role="radiogroup"], [role="group"], [role="switch"]';
  const CONTROLS = `${FIELDS}, button`;

  // eslint-disable-next-line unicorn/consistent-function-scoping -- only this function is sent to the page
  const nameOf = (control: Element): string => {
    const labelledBy = control.getAttribute("aria-labelledby");
    const label =
      control.getAttribute("aria-label") ??
      (labelledBy ? document.querySelector(`#${CSS.escape(labelledBy)}`)?.textContent : undefined) ??
      control.getAttribute("placeholder") ??
      control.textContent ??
      "";
    return `"${label.trim().replaceAll(/\s+/g, " ").slice(0, 40)}"`;
  };

  /** The one line of controls a child of the row holds, or nothing. */
  const lineOf = (child: Element) => {
    if (child.getBoundingClientRect().height > BLOCK_PX) return;
    const all = [...(child.matches(CONTROLS) ? [child] : []), ...child.querySelectorAll(CONTROLS)];
    const controls = all
      .filter((control) => !all.some((other) => other !== control && other.contains(control)))
      .filter((control) => (control as HTMLElement).checkVisibility({ visibilityProperty: true }))
      .map((control) => ({ control, box: control.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1 && box.height <= ONE_LINE_PX);
    const first = controls[0];
    if (!first) return;
    const middle = first.box.top + first.box.height / 2;
    const oneLine = controls.every(
      ({ box }) => Math.abs(box.top + box.height / 2 - middle) <= TOLERANCE_PX,
    );
    if (!oneLine) return;
    return {
      name: nameOf(first.control),
      field: controls.some(({ control }) => control.matches(FIELDS)),
      middle,
      top: first.box.top,
      bottom: first.box.bottom,
    };
  };

  const found = new Set<string>();
  for (const row of document.querySelectorAll("body *")) {
    if (row.childElementCount < 2) continue;
    const style = getComputedStyle(row);
    if (!style.display.endsWith("flex") || !style.flexDirection.startsWith("row")) continue;
    const lines = [...row.children].map((child) => lineOf(child)).filter((line) => line !== undefined);
    for (const [index, line] of lines.entries()) {
      for (const other of lines.slice(index + 1)) {
        // Two buttons of different sizes are a matter of taste; a field is not.
        if (!line.field && !other.field) continue;
        // A row that wrapped has several lines.
        if (line.bottom <= other.top || other.bottom <= line.top) continue;
        const offset = Math.abs(line.middle - other.middle);
        if (offset <= TOLERANCE_PX) continue;
        found.add(`${line.name} and ${other.name} are ${offset.toFixed(1)}px apart`);
      }
    }
  }
  // Fields side by side in a grid (a form in columns): their controls sit on one
  // line too, however long the help above one of them is.
  /** A field starts with its label; lower down, the label is part of a card. */
  const LABEL_AT_TOP_PX = 8;
  /** The one labeled field a cell of a grid holds, or nothing. */
  const fieldOf = (cell: Element) => {
    const labels = cell.querySelectorAll("label");
    const label = labels[0];
    if (labels.length !== 1 || !label) return;
    if (label.getBoundingClientRect().top - cell.getBoundingClientRect().top > LABEL_AT_TOP_PX) return;
    const control = [...cell.querySelectorAll(FIELDS)].find((candidate) => {
      const box = candidate.getBoundingClientRect();
      return (
        (candidate as HTMLElement).checkVisibility({ visibilityProperty: true }) &&
        box.width > 1 &&
        box.height > 1 &&
        box.height <= ONE_LINE_PX
      );
    });
    if (!control) return;
    const box = control.getBoundingClientRect();
    return { name: nameOf(control), middle: box.top + box.height / 2, cell: cell.getBoundingClientRect() };
  };

  for (const grid of document.querySelectorAll("body *")) {
    if (grid.childElementCount < 2 || !getComputedStyle(grid).display.endsWith("grid")) continue;
    const fields = [...grid.children].map((cell) => fieldOf(cell)).filter((field) => field !== undefined);
    for (const [index, field] of fields.entries()) {
      for (const other of fields.slice(index + 1)) {
        const sideBySide =
          (field.cell.right <= other.cell.left || other.cell.right <= field.cell.left) &&
          field.cell.top < other.cell.bottom &&
          other.cell.top < field.cell.bottom;
        const offset = Math.abs(field.middle - other.middle);
        if (!sideBySide || offset <= TOLERANCE_PX) continue;
        found.add(`${field.name} and ${other.name} are ${offset.toFixed(1)}px apart`);
      }
    }
  }
  return [...found];
}
