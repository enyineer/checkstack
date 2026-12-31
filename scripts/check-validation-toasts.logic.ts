/**
 * Validation-toast audit of frontend source: a form must say what is wrong
 * NEXT TO the field (`FormError` under the input, `aria-invalid`), not in a
 * toast that disappears and points at nothing. A toast is for the outcome of
 * an action ("Saved"), never for "Name is required".
 *
 * Flags `toast.error(...)` / `toast.warning(...)` whose message (a string or
 * template literal, possibly on the next line) reads as field validation.
 */

const TOAST_CALL = /toast\.(?:error|warning)\(\s*(["'`])([^"'`]*)\1/g;

const VALIDATION_WORDING =
  /\b(?:is|are) required\b|\brequired\.?$|^please (?:select|enter|pick|choose|provide|fill)\b|\bmust be (?:filled|provided|selected|entered)\b/i;

/** Remove comments so a mention in a comment does not count. */
function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:])\/\/[^\n]*/g, (_match, prefix: string) => prefix);
}

/** The validation messages a source file raises as toasts. */
export function findValidationToasts({ source }: { source: string }): string[] {
  const found: string[] = [];
  for (const match of stripComments(source).matchAll(TOAST_CALL)) {
    const message = match[2]?.trim() ?? "";
    if (VALIDATION_WORDING.test(message)) found.push(message);
  }
  return found;
}
