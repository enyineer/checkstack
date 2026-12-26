import { saysOptional } from "./check-form-hints.logic.ts";

/**
 * Audit of hand-written forms: the parts the kit draws, drawn again by hand.
 *
 * - `optional-word`: "(optional)", "Optional." and the like in a label, a hint
 *   or a placeholder. Use `optional` on `FormRow` / `Label`.
 * - `hand-placed-icon`: an input padded with `pl-*` for an icon that lies over
 *   it. Use `leadingIcon` on `Input` / `PasswordField`.
 * - `native-validation`: a `<form>` that lets the browser report problems, in
 *   the browser's language. Use `useFormErrors` or `noValidate`.
 * - `guard-without-bar`: an editor that guards unsaved changes but has no save
 *   bar, so nobody sees what a save does. Use `EditorSaveBar`.
 */
export type FormPartRule =
  | "optional-word"
  | "hand-placed-icon"
  | "native-validation"
  | "guard-without-bar";

/** The source without comments; line numbers stay. */
export function withoutComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:"'`\w])\/\/[^\n]*/g, (_match, prefix: string) => prefix);
}

/** Every opening tag of an element, with its attributes. */
function openingTags({ source, tag }: { source: string; tag: string }): string[] {
  const tags: string[] = [];
  for (const match of source.matchAll(new RegExp(String.raw`<${tag}(?=[\s>])`, "g"))) {
    let depth = 0;
    let end = match.index;
    while (end < source.length) {
      const char = source[end];
      if (char === "{") depth++;
      if (char === "}") depth--;
      if (char === ">" && depth === 0) break;
      end++;
    }
    tags.push(source.slice(match.index, end + 1));
  }
  return tags;
}

/** Texts of a form: label, hint and placeholder props, and what a label or a help line contains. */
function formTexts(source: string): string[] {
  const props = [...source.matchAll(/\b(?:label|hint|placeholder|description|aria-label|ariaLabel)=\{?"([^"\n]*)"/g)];
  const labels = [...source.matchAll(/<(?:Label|HelpLabel|p)\b[^<]*?>\s*([^<{]+)/g)];
  return [...props, ...labels].map((match) => (match[1] ?? "").replaceAll(/\s+/g, " ").trim());
}

export function auditFormParts({ source: raw }: { source: string }): FormPartRule[] {
  const source = withoutComments(raw);
  const findings: FormPartRule[] = [];
  for (const text of formTexts(source)) if (saysOptional(text)) findings.push("optional-word");
  for (const tag of [
    ...openingTags({ source, tag: "Input" }),
    ...openingTags({ source, tag: "PasswordField" }),
  ]) {
    if (/className="[^"]*\bpl-(?:[7-9]|1\d)\b/.test(tag)) findings.push("hand-placed-icon");
  }
  for (const tag of openingTags({ source, tag: "form" })) {
    if (!/\bnoValidate\b|\.formProps\(/.test(tag)) findings.push("native-validation");
  }
  if (/\buseUnsavedChangesGuard\(\{/.test(source) && !/<(?:EditorSaveBar|ConnectorSetupLayout)\b/.test(source)) {
    findings.push("guard-without-bar");
  }
  return findings;
}
