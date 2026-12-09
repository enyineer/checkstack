/**
 * Remove every trailing `/` from a string (a base URL, a path).
 *
 * A linear scan instead of `value.replace(/\/+$/, "")`: that regex backtracks
 * polynomially on input with many slashes not at the end ("////...x"), which
 * CodeQL reports as js/polynomial-redos on user- or config-supplied URLs.
 */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.codePointAt(end - 1) === 47) end--;
  return end === value.length ? value : value.slice(0, end);
}
