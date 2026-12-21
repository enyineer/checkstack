/**
 * Pure rules of the full-page editor kit (`EditorPage`, `EditorSection`,
 * `EditorSectionIndex`, `EditorSaveBar`). See `editor-page.logic.test.ts`.
 */

/** One section of an editor page, in page order. */
export interface EditorSectionDef<Id extends string = string> {
  id: Id;
  title: string;
}

/** A reason Save cannot write the page yet, anchored where it is fixed. */
export interface EditorIssue<Id extends string = string> {
  section: Id;
  /** DOM id to jump to: a field, or the section's anchor. */
  anchor: string;
  message: string;
}

/** The result of one step of a multi-step save, shown until the next save. */
export interface EditorSaveResult {
  key: string;
  label: string;
  ok: boolean;
  message?: string;
}

/** DOM id of a section anchor. `prefix` keeps two editors on one page apart. */
export function editorSectionAnchor({
  prefix,
  section,
}: {
  prefix: string;
  section: string;
}): string {
  return `${prefix}-section-${section}`;
}

/** Blocker count per section (0 for a section without any). */
export function issueCountsBySection<Id extends string>({
  sections,
  issues,
}: {
  sections: ReadonlyArray<EditorSectionDef<Id>>;
  issues: ReadonlyArray<EditorIssue<Id>>;
}): Record<Id, number> {
  const counts = Object.fromEntries(sections.map((section) => [section.id, 0])) as Record<Id, number>;
  for (const issue of issues) {
    if (issue.section in counts) counts[issue.section] += 1;
  }
  return counts;
}

/**
 * The save button. Edit: "Save" while dirty, "Retry" after a failed step,
 * "No changes" (disabled) otherwise. Create: always enabled, with the page's
 * own label (e.g. "Schedule maintenance"), also after a failed attempt. A
 * create-mode page that edits something that already exists (a settings page
 * built on the create kit) passes `requireChanges`: it then reads "No changes"
 * (disabled) until the form is dirty, like an edit page.
 */
export function editorSaveState({
  mode,
  dirty,
  failedCount,
  createLabel = "Create",
  saveLabel = "Save",
  requireChanges = false,
}: {
  mode: "create" | "edit";
  dirty: boolean;
  failedCount: number;
  createLabel?: string;
  saveLabel?: string;
  requireChanges?: boolean;
}): { label: string; enabled: boolean } {
  if (mode === "create") {
    if (requireChanges && !dirty && failedCount === 0) {
      return { label: "No changes", enabled: false };
    }
    return { label: createLabel, enabled: true };
  }
  if (failedCount > 0) return { label: "Retry", enabled: true };
  return dirty ? { label: saveLabel, enabled: true } : { label: "No changes", enabled: false };
}

/**
 * Whether the save bar lists what blocks the save. An untouched form must not
 * open with "Fix before saving": the blockers appear once the person has edited
 * something or tried to save (Save always explains what to fix).
 */
export function shouldRevealIssues({
  dirty,
  attempted,
}: {
  dirty: boolean;
  attempted: boolean;
}): boolean {
  return dirty || attempted;
}

/** Ctrl or Cmd + S. */
export function isSaveShortcut({
  key,
  metaKey,
  ctrlKey,
}: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}): boolean {
  return (metaKey || ctrlKey) && (key === "s" || key === "S");
}

/** `text` cut at a word boundary to at most `max` characters, with an ellipsis. */
export function shortenAtWord({ text, max }: { text: string; max: number }): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 3);
  // A cut right before a space ends on a whole word already.
  const space = text.charAt(cut.length) === " " ? cut.length : cut.lastIndexOf(" ");
  let head = space > max / 2 ? cut.slice(0, space) : cut;
  // Drop trailing punctuation and spaces before the ellipsis.
  while (head.length > 0 && " ,;:.(-".includes(head.at(-1) ?? "")) head = head.slice(0, -1);
  return `${head}...`;
}

/**
 * The section being read: the last one (in page order) whose top is at or
 * above `offset` from the top of the viewport; the first when none is. When
 * the page is scrolled to its end the last section is the one being read,
 * even if it is too short for its top to reach the offset.
 */
export function activeSectionAt<Id extends string>({
  tops,
  offset,
  atBottom = false,
}: {
  /** Each section's top, relative to the viewport, in page order. */
  tops: ReadonlyArray<{ id: Id; top: number }>;
  offset: number;
  atBottom?: boolean;
}): Id | undefined {
  if (atBottom && tops.length > 0) return tops.at(-1)?.id;
  let active = tops[0]?.id;
  for (const { id, top } of tops) if (top <= offset) active = id;
  return active;
}

/**
 * Where a scrolled-to anchor lands. A field is centred; an element taller than
 * about half the visible area (a whole section) aligns its top, so its heading
 * stays in view instead of being scrolled past.
 */
export function anchorScrollBlock({
  elementHeight,
  viewportHeight,
}: {
  elementHeight: number;
  viewportHeight: number;
}): "center" | "start" {
  return elementHeight > viewportHeight / 2 ? "start" : "center";
}

/** The section that holds an anchor: the section's own anchor, or an issue's. */
export function sectionOfAnchor<Id extends string>({
  anchor,
  prefix,
  sections,
  issues = [],
}: {
  anchor: string;
  prefix: string;
  sections: ReadonlyArray<EditorSectionDef<Id>>;
  issues?: ReadonlyArray<EditorIssue<Id>>;
}): Id | undefined {
  const own = sections.find(
    (section) => editorSectionAnchor({ prefix, section: section.id }) === anchor,
  );
  if (own) return own.id;
  return issues.find((issue) => issue.anchor === anchor)?.section;
}

/** An editor needs at least this many sections before an index is worth a column. */
export const MIN_SECTIONS_FOR_INDEX = 3;

/**
 * Whether the editor shows its section index: only with
 * {@link MIN_SECTIONS_FOR_INDEX} or more sections. One or two sections are
 * visible at a glance, and the column would only cost the form 176px (and, on
 * a settings editor, add a third navigation column). Pure.
 */
export function shouldShowSectionIndex({
  sectionCount,
}: {
  sectionCount: number;
}): boolean {
  return sectionCount >= MIN_SECTIONS_FOR_INDEX;
}
