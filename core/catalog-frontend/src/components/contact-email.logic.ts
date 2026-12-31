import { requiredMessage } from "@checkstack/common";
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

/** Users shown per page of the contact user picker. */
export const USER_PAGE_SIZE = 20;

/**
 * Inline errors of the add-contact form: a user contact needs a picked user,
 * a mailbox contact a plausible e-mail address.
 */
export function contactFormErrors({
  userId,
  email,
}: {
  userId: string;
  email: string;
}): { user?: string; email?: string } {
  const trimmed = email.trim();
  let emailError: string | undefined;
  if (trimmed === "") emailError = requiredMessage({ field: "email address" });
  else if (!isPlausibleEmail({ email: trimmed })) {
    emailError = "Enter a valid email address, e.g. team@example.com.";
  }
  return {
    ...(userId ? {} : { user: requiredMessage({ field: "user", verb: "choose" }) }),
    ...(emailError ? { email: emailError } : {}),
  };
}

/**
 * One page of the user picker from a directory search: users already on the
 * system are left out BEFORE paging, so a page is never short because of them.
 */
export function pageOfUsers({
  users,
  excludeIds,
  offset,
}: {
  users: ReadonlyArray<{ id: string; name: string; email: string }>;
  excludeIds: ReadonlySet<string>;
  offset: number;
}): { items: Array<{ id: string; name: string }>; hasMore: boolean } {
  const available = users.filter((user) => !excludeIds.has(user.id));
  return {
    items: available
      .slice(offset, offset + USER_PAGE_SIZE)
      .map((user) => ({ id: user.id, name: `${user.name} (${user.email})` })),
    hasMore: available.length > offset + USER_PAGE_SIZE,
  };
}
