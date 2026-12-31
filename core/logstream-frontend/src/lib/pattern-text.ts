/** The skeleton marker of a mined pattern, the engine's own syntax. */
const WILDCARD = "<*>";

/**
 * A pattern template as plain text: each variable slot reads as three dots, so
 * a title or a screen reader never meets the engine's `<*>` syntax.
 */
export function patternText({ template }: { template: string }): string {
  return template.replaceAll(WILDCARD, "\u00B7\u00B7\u00B7");
}
