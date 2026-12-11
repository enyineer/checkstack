/**
 * Form-control audit of frontend source (critic-3 guard 2): the shared kit
 * replaces two hand-rolled controls that keep coming back.
 *
 * - `native-select`: a raw `<select>` element. Use `Select` (or `SchemaForm`
 *   with `field.enum`) from `@checkstack/ui`.
 * - `time-number`: an `<Input type="number">` whose label or unit nearby names
 *   a time unit. Use `DurationInput` (or `field.duration`).
 */

export type FormControlRule = "native-select" | "time-number";

/** How many lines around a number input count as its label. */
const LABEL_WINDOW = 6;

const TIME_WORD =
  /\b(?:ms|millis(?:econds?)?|secs?|seconds?|mins?|minutes?|hours?|hrs?|days?|interval|timeout)\b/i;

/** A JSX `min` / `max` bounds prop, e.g. `min={1}` or `max="100"`. */
const BOUND_PROP = /\b(?:min|max)=(?:\{[^}\n]*\}|"[^"\n]*"|'[^'\n]*')/g;

/** Remove comments so a mention in a comment does not count. */
function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:])\/\/[^\n]*/g, (_match, prefix: string) => prefix);
}

export function auditFormControls({
  source,
}: {
  source: string;
}): Record<FormControlRule, number> {
  const lines = stripComments(source).split("\n");
  let nativeSelect = 0;
  let timeNumber = 0;
  for (const [index, line] of lines.entries()) {
    if (/<select(?:[\s>]|$)/.test(line)) nativeSelect++;
    if (/type=["{]+["']?number["']?/.test(line)) {
      // Only an `<Input>`/`<input>` element (not a zod type or a prop value).
      const opening = lines
        .slice(Math.max(0, index - 3), index + 1)
        .join("\n");
      if (!/<(?:Input|input)\b/.test(opening)) continue;
      // `min={1}` / `max="10"` are bounds props, not the unit "min(utes)".
      const window = lines
        .slice(Math.max(0, index - LABEL_WINDOW), index + LABEL_WINDOW + 1)
        .join("\n")
        .replaceAll(BOUND_PROP, "");
      if (TIME_WORD.test(window)) timeNumber++;
    }
  }
  return { "native-select": nativeSelect, "time-number": timeNumber };
}
