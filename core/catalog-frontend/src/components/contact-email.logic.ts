/**
 * The mailbox-contact form's basic email check: exactly the strings
 * `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` accepts (one `@`, no whitespace, a dot inside
 * the domain with characters on both sides), without that regex's overlapping
 * `[^\s@]+\.[^\s@]+`, which backtracks quadratically on a long dotless domain.
 */
export function isPlausibleEmail({ email }: { email: string }): boolean {
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return false;
  const domain = email.slice(email.indexOf("@") + 1);
  return domain.slice(1, -1).includes(".");
}
