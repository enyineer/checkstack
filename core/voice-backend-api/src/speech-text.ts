const MAX_TEXT_LENGTH = 1000;

/**
 * Plain speech only: control characters out, whitespace collapsed, bounded.
 * What an engine that passes text to a program or a server runs the prompt
 * through first (never trust text to be shell-, flag- or protocol-safe: engines
 * still pass it as an argument, not through a shell).
 */
export function prepareSpeechText({ text }: { text: string }): string {
  const cleaned = text
    // eslint-disable-next-line no-control-regex
    .replaceAll(/[\u0000-\u001F\u007F]/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  if (cleaned === "") throw new Error("There is nothing to say");
  return cleaned.slice(0, MAX_TEXT_LENGTH);
}
