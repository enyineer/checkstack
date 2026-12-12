import { describe, expect, it } from "bun:test";
import {
  applyStarterChoice,
  codeFieldDescriptionMode,
  canOfferStarterChoices,
  matchingStarterId,
  pickStarterForEmptyField,
  starterChoicesFor,
} from "./starterTemplateSelector";
import type { EditorStarterTemplates, StarterTemplateChoice } from "./types";

const CHOICES: StarterTemplateChoice[] = [
  { id: "success", label: "Return success", content: "export default { success: true };\n" },
  { id: "fetch", label: "Fetch a URL", content: "const res = await fetch(url);\n" },
];

describe("named starter choices", () => {
  it("seeds an empty field with the FIRST choice", () => {
    expect(
      pickStarterForEmptyField({
        value: "",
        selectedType: "typescript",
        starterTemplates: { typescript: CHOICES },
      }),
    ).toBe(CHOICES[0]!.content);
  });

  it("treats a plain string as one default choice and drops empty ones", () => {
    expect(
      starterChoicesFor({ selectedType: "shell", starterTemplates: { shell: "echo hi" } }),
    ).toEqual([{ id: "default", label: "Starter", content: "echo hi" }]);
    expect(starterChoicesFor({ selectedType: "shell", starterTemplates: { shell: "" } })).toEqual([]);
    expect(
      starterChoicesFor({
        selectedType: "typescript",
        starterTemplates: { typescript: [...CHOICES, { id: "x", label: "X", content: "" }] },
      }),
    ).toHaveLength(2);
    expect(starterChoicesFor({ selectedType: "shell" })).toEqual([]);
  });

  it("recognises an unchanged starter, ignoring surrounding whitespace", () => {
    expect(matchingStarterId({ value: `  ${CHOICES[1]!.content}  `, choices: CHOICES })).toBe("fetch");
    expect(matchingStarterId({ value: "edited", choices: CHOICES })).toBeUndefined();
  });

  it("offers the menu whenever a starter differs from the editor content", () => {
    expect(canOfferStarterChoices({ value: "", choices: CHOICES })).toBe(true);
    expect(canOfferStarterChoices({ value: CHOICES[0]!.content, choices: CHOICES })).toBe(true);
    // A custom script can be replaced too: picking hands back an undo.
    expect(canOfferStarterChoices({ value: "my own script", choices: CHOICES })).toBe(true);
    expect(
      canOfferStarterChoices({ value: "my own script", choices: CHOICES.slice(0, 1) }),
    ).toBe(true);
    // The only starter is already in the editor: nothing to pick.
    expect(
      canOfferStarterChoices({ value: CHOICES[0]!.content, choices: CHOICES.slice(0, 1) }),
    ).toBe(false);
    expect(canOfferStarterChoices({ value: "", choices: [] })).toBe(false);
  });

  it("returns an undo only when picking a starter discards the user's script", () => {
    // Regression: picking a starter on a saved custom script silently
    // overwrote it.
    expect(
      applyStarterChoice({ value: "my own script", choices: CHOICES, choiceId: "fetch" }),
    ).toEqual({ content: CHOICES[1]!.content, label: "Fetch a URL", undoValue: "my own script" });
    // Swapping one untouched starter for another loses nothing.
    expect(
      applyStarterChoice({ value: CHOICES[0]!.content, choices: CHOICES, choiceId: "fetch" }),
    ).toEqual({ content: CHOICES[1]!.content, label: "Fetch a URL" });
    expect(applyStarterChoice({ value: "", choices: CHOICES, choiceId: "success" })).toEqual({
      content: CHOICES[0]!.content,
      label: "Return success",
    });
    // The same starter again, or an unknown id: nothing to do.
    expect(
      applyStarterChoice({ value: CHOICES[1]!.content, choices: CHOICES, choiceId: "fetch" }),
    ).toBeUndefined();
    expect(applyStarterChoice({ value: "", choices: CHOICES, choiceId: "nope" })).toBeUndefined();
  });
});

/**
 * Regression suite for the starter-template seeding behaviour in
 * `MultiTypeEditorField`.
 *
 * The previous implementation gated seeding behind an `isInitialMount`
 * ref that a sibling effect with `[value]` deps flipped to false BEFORE
 * the seed effect ran — so seeding silently no-op'd on every mount and
 * users always saw a blank canvas. The refactored seed effect delegates
 * to this pure function; testing it here proves the decision is correct
 * regardless of the React effect ordering trap.
 */

const STARTERS = {
  typescript: "// starter for TypeScript",
  shell: "#!/bin/sh\necho starter for shell",
} satisfies EditorStarterTemplates;

describe("pickStarterForEmptyField", () => {
  it("returns the starter for the selected language when the field is empty", () => {
    expect(
      pickStarterForEmptyField({
        value: "",
        selectedType: "typescript",
        starterTemplates: STARTERS,
      }),
    ).toBe(STARTERS.typescript);
  });

  it("returns the starter when the value is whitespace-only", () => {
    // The original bug let trailing whitespace block the seed; explicit
    // coverage so we don't regress.
    expect(
      pickStarterForEmptyField({
        value: "   \n\t  ",
        selectedType: "typescript",
        starterTemplates: STARTERS,
      }),
    ).toBe(STARTERS.typescript);
  });

  it("returns undefined when the field already has content (don't clobber)", () => {
    expect(
      pickStarterForEmptyField({
        value: "// user's existing code",
        selectedType: "typescript",
        starterTemplates: STARTERS,
      }),
    ).toBeUndefined();
  });

  it("returns undefined when value is undefined and no starter is defined for the selected language", () => {
    expect(
      pickStarterForEmptyField({
        value: undefined,
        selectedType: "json",
        starterTemplates: STARTERS,
      }),
    ).toBeUndefined();
  });

  it("returns undefined when no `starterTemplates` are provided at all", () => {
    expect(
      pickStarterForEmptyField({
        value: "",
        selectedType: "typescript",
      }),
    ).toBeUndefined();
  });

  it("returns the shell starter when shell is selected", () => {
    expect(
      pickStarterForEmptyField({
        value: undefined,
        selectedType: "shell",
        starterTemplates: STARTERS,
      }),
    ).toBe(STARTERS.shell);
  });

  it("treats an empty-string starter as 'no starter available'", () => {
    // We never want to install a literal empty string on top of an
    // already-empty field; that would just look like the seed silently
    // did nothing.
    expect(
      pickStarterForEmptyField({
        value: "",
        selectedType: "typescript",
        starterTemplates: { typescript: "" },
      }),
    ).toBeUndefined();
  });
});

describe("codeFieldDescriptionMode", () => {
  it("folds a script's how-to description and keeps other helper lines inline", () => {
    // Regression: the inline-script SDK prose with raw backticks crowded the
    // code editor.
    expect(codeFieldDescriptionMode({ selectedType: "typescript" })).toBe("collapsed");
    expect(codeFieldDescriptionMode({ selectedType: "javascript" })).toBe("collapsed");
    expect(codeFieldDescriptionMode({ selectedType: "shell" })).toBe("collapsed");
    expect(codeFieldDescriptionMode({ selectedType: "json" })).toBe("inline");
    expect(codeFieldDescriptionMode({ selectedType: "raw" })).toBe("inline");
  });
});
