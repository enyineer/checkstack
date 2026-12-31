/**
 * Linear-time trimming of a fixed character set.
 *
 * Replaces regexes like `value.replace(/=+$/, "")` or `/^-+|-+$/g`: an
 * unanchored `x+$` retries at every start position, so input with a long run
 * of `x` that does not end the string ("====...a") costs quadratic time
 * (polynomial ReDoS, CodeQL js/polynomial-redos). These helpers scan from the
 * ends once.
 *
 * `chars` is a set of single UTF-16 code units (e.g. `"=-_"`, `".,!?;:"`).
 */
interface TrimCharsInput {
  value: string;
  chars: string;
}

/** Remove every leading character contained in `chars`. */
export function trimCharsStart({ value, chars }: TrimCharsInput): string {
  let start = 0;
  while (start < value.length && chars.includes(value.charAt(start))) start++;
  return start === 0 ? value : value.slice(start);
}

/** Remove every trailing character contained in `chars`. */
export function trimCharsEnd({ value, chars }: TrimCharsInput): string {
  let end = value.length;
  while (end > 0 && chars.includes(value.charAt(end - 1))) end--;
  return end === value.length ? value : value.slice(0, end);
}

/** Remove every leading and trailing character contained in `chars`. */
export function trimChars({ value, chars }: TrimCharsInput): string {
  return trimCharsEnd({ value: trimCharsStart({ value, chars }), chars });
}
