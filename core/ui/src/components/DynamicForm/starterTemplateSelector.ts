import type {
  EditorStarterTemplates,
  EditorType,
  StarterTemplateChoice,
} from "./types";

/**
 * The named starter choices for a language. A plain-string starter is one
 * unnamed choice (`id: "default"`); a missing or empty starter is none.
 */
export function starterChoicesFor({
  selectedType,
  starterTemplates,
}: {
  selectedType: EditorType;
  starterTemplates?: EditorStarterTemplates;
}): ReadonlyArray<StarterTemplateChoice> {
  const starter = starterTemplates?.[selectedType];
  if (starter === undefined) return [];
  if (typeof starter === "string") {
    return starter.length === 0
      ? []
      : [{ id: "default", label: "Starter", content: starter }];
  }
  return starter.filter((choice) => choice.content.length > 0);
}

/**
 * Pure decision function powering the "seed empty editor with a starter
 * template" behaviour in `MultiTypeEditorField`. Returns the starter
 * content to install (the FIRST choice of the language), or `undefined` if
 * the field shouldn't be touched.
 *
 * Used both on first mount and when the user switches editor language on
 * a still-empty field, so a single source of truth governs both paths
 * (and a single test suite covers them).
 *
 * Returns `undefined` when:
 *  - the field already has non-whitespace content (don't clobber user input)
 *  - no `starterTemplates` were provided
 *  - no starter exists for the currently-selected language
 *  - the matching starter is the empty string
 */
export function pickStarterForEmptyField({
  value,
  selectedType,
  starterTemplates,
}: {
  value: string | undefined;
  selectedType: EditorType;
  starterTemplates?: EditorStarterTemplates;
}): string | undefined {
  const trimmed = (value ?? "").trim();
  if (trimmed.length > 0) return undefined;
  return starterChoicesFor({ selectedType, starterTemplates })[0]?.content;
}

/**
 * Which starter the current value is, if any (compared ignoring
 * surrounding whitespace). `undefined` once the user edited it.
 */
export function matchingStarterId({
  value,
  choices,
}: {
  value: string | undefined;
  choices: ReadonlyArray<StarterTemplateChoice>;
}): string | undefined {
  const trimmed = (value ?? "").trim();
  return choices.find((choice) => choice.content.trim() === trimmed)?.id;
}

/**
 * Whether to offer the "Start from a template..." menu: at least one
 * starter differs from what the editor holds now. Replacing a script the
 * user wrote is allowed, because `applyStarterChoice` hands back an undo
 * for it (see the inline Undo notice in `MultiTypeEditorField`).
 */
export function canOfferStarterChoices({
  value,
  choices,
}: {
  value: string | undefined;
  choices: ReadonlyArray<StarterTemplateChoice>;
}): boolean {
  const trimmed = (value ?? "").trim();
  return choices.some((choice) => choice.content.trim() !== trimmed);
}

/** What picking a starter does to the editor. */
export interface StarterApplication {
  /** The new editor content. */
  content: string;
  /** The picked starter's label, for the notice. */
  label: string;
  /**
   * The content to restore on Undo. Present only when the replacement
   * discarded work: the editor held text that is not itself an unchanged
   * starter. Swapping one untouched starter for another loses nothing.
   */
  undoValue?: string;
}

/**
 * Pure decision for picking a starter from the menu. Returns `undefined`
 * for an unknown id or when the starter is already what the editor holds.
 */
export function applyStarterChoice({
  value,
  choices,
  choiceId,
}: {
  value: string | undefined;
  choices: ReadonlyArray<StarterTemplateChoice>;
  choiceId: string;
}): StarterApplication | undefined {
  const choice = choices.find((c) => c.id === choiceId);
  if (!choice) return undefined;
  const previous = value ?? "";
  if (previous.trim() === choice.content.trim()) return undefined;
  const discardsWork =
    previous.trim().length > 0 &&
    matchingStarterId({ value: previous, choices }) === undefined;
  return {
    content: choice.content,
    label: choice.label,
    ...(discardsWork ? { undoValue: previous } : {}),
  };
}

/** Languages whose field is a script: its description is a how-to. */
const SCRIPT_EDITOR_TYPES: ReadonlySet<EditorType> = new Set([
  "typescript",
  "javascript",
  "shell",
]);

/**
 * How a code field shows its description: a script's description is a
 * developer how-to (SDK calls, markdown backticks), so it folds into a
 * collapsed "How scripts work" rendered as markdown, and the editor keeps the
 * room. Other editors keep the short helper line under the label.
 */
export function codeFieldDescriptionMode({
  selectedType,
}: {
  selectedType: EditorType;
}): "inline" | "collapsed" {
  return SCRIPT_EDITOR_TYPES.has(selectedType) ? "collapsed" : "inline";
}
