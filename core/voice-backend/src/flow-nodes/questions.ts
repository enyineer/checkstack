/**
 * True when what is spoken ends with a question, closing quotes and brackets
 * aside. Both call languages write the question mark the same way.
 */
export function endsWithQuestion({ text }: { text: string }): boolean {
  return /\?[\s"'”“»«)\]]*$/u.test(text);
}
