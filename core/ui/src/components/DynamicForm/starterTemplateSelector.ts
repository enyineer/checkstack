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
 * Whether to offer the "Start from" menu: there is more than one choice,
 * and switching cannot lose work (the field is empty or still holds an
 * unchanged starter).
 */
export function canOfferStarterChoices({
  value,
  choices,
}: {
  value: string | undefined;
  choices: ReadonlyArray<StarterTemplateChoice>;
}): boolean {
  if (choices.length < 2) return false;
  if ((value ?? "").trim().length === 0) return true;
  return matchingStarterId({ value, choices }) !== undefined;
}
