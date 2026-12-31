/**
 * True when what is spoken ends with a question, closing quotes and brackets
 * aside. Both call languages write the question mark the same way.
 */
export function endsWithQuestion({ text }: { text: string }): boolean {
  return /\?[\s"'”“»«)\]]*$/u.test(text);
}

/** True when a goodbye already says that the alert stays open. */
export function saysStillOpen({ text }: { text: string }): boolean {
  return /\b(?:(?:stays|remains|still)\s+open|(?:bleibt\s+(?:noch\s+)?|noch\s+)offen)\b/i.test(
    text,
  );
}
