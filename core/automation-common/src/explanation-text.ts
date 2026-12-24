/**
 * Text of an explanation. The server writes it, but only the reader's browser
 * knows the reader's time zone and clock style, so a moment travels as data
 * inside the sentence and is written where it is shown.
 */
import { z } from "zod";

export const ExplanationPartsSchema = z
  .array(z.union([z.string(), z.object({ time: z.coerce.date() })]))
  .describe("The same text in parts, in order, when it contains moments ({ time }).");
export type ExplanationParts = z.infer<typeof ExplanationPartsSchema>;

/** Text, or its parts when it contains moments. */
export type ExplanationText = string | ExplanationParts;

/** Write a sentence with moments in it: ``explain`Checked at ${date}.` ``. */
export function explain(
  strings: TemplateStringsArray,
  ...values: ReadonlyArray<string | number | Date>
): ExplanationText {
  const parts: Array<string | { time: Date }> = [];
  const push = (text: string) => {
    if (text === "") return;
    const last = parts.at(-1);
    if (typeof last === "string") parts[parts.length - 1] = last + text;
    else parts.push(text);
  };
  for (const [index, text] of strings.entries()) {
    push(text);
    const value = values[index];
    if (value instanceof Date) parts.push({ time: value });
    else if (value !== undefined) push(String(value));
  }
  return normalize(parts);
}

/** Join sentences with a space, leaving out the missing ones. */
export function joinExplanation(
  texts: ReadonlyArray<ExplanationText | undefined>,
): ExplanationText | undefined {
  const present = texts.filter(
    (text): text is ExplanationText => text !== undefined && text.length > 0,
  );
  if (present.length === 0) return undefined;
  const parts: Array<string | { time: Date }> = [];
  for (const [index, text] of present.entries()) {
    for (const part of [...(index > 0 ? [" "] : []), ...(typeof text === "string" ? [text] : text)]) {
      const last = parts.at(-1);
      if (typeof part === "string" && typeof last === "string") parts[parts.length - 1] = last + part;
      else parts.push(part);
    }
  }
  return normalize(parts);
}

function normalize(parts: Array<string | { time: Date }>): ExplanationText {
  if (parts.length === 0) return "";
  const [only] = parts;
  return parts.length === 1 && typeof only === "string" ? only : parts;
}

/** The text as one string, with each moment written by `formatTime`. */
export function explanationToString({
  text,
  formatTime,
}: {
  text: ExplanationText;
  formatTime: (time: Date) => string;
}): string {
  if (typeof text === "string") return text;
  return text.map((part) => (typeof part === "string" ? part : formatTime(part.time))).join("");
}
