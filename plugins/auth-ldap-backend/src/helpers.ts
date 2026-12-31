import {
  ConstraintViolationError,
  InappropriateAuthError,
  InvalidCredentialsError,
  UnwillingToPerformError,
} from "ldapts";
import { z } from "zod";

/**
 * Helper to extract groups from LDAP entry (multi-valued attribute)
 * Returns all group DNs as an array of strings
 */
export const extractGroups = ({
  ldapEntry,
  memberOfAttribute,
}: {
  ldapEntry: Record<string, unknown>;
  memberOfAttribute: string;
}): string[] => {
  const value = ldapEntry[memberOfAttribute];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.map(String);
  return [];
};

/**
 * Escape a value for safe interpolation into an LDAP search filter
 * (RFC 4515, section 3): `\`, `*`, `(`, `)` and NUL are replaced by their
 * `\XX` hex escapes. Without this a username such as `*` or `admin)(uid=*`
 * changes the filter's meaning (wildcard matching / filter injection).
 *
 * The backslash is escaped FIRST so the escapes added for the other characters
 * are not escaped a second time.
 */
export const escapeLdapFilterValue = (value: string): string =>
  value
    .replaceAll("\\", String.raw`\5c`)
    .replaceAll("*", String.raw`\2a`)
    .replaceAll("(", String.raw`\28`)
    .replaceAll(")", String.raw`\29`)
    .replaceAll("\0", String.raw`\00`);

/**
 * Build the search filter from the admin's template, substituting EVERY `{0}`
 * with the RFC 4515-escaped username. A replacer function is used so `$`
 * sequences in the username are never interpreted as replacement patterns.
 */
export const buildLdapSearchFilter = ({
  template,
  username,
}: {
  template: string;
  username: string;
}): string => {
  const escaped = escapeLdapFilterValue(username);
  return template.replaceAll("{0}", () => escaped);
};

/** Ids longer than this do not fit an account id. */
const MAX_ACCOUNT_ID_LENGTH = 200;

/**
 * The account id of an authenticated directory entry: its username attribute in
 * lower case. Directories match a username without regard to letter case, and a
 * filter may match on more than one attribute, so the name as it was typed is
 * not an identity. An entry without the attribute falls back to the typed name.
 *
 * `previousAccountIds` are the ids this entry may already be stored under:
 * earlier versions recorded the name as it was typed.
 */
export const ldapAccountIds = ({
  entry,
  usernameAttribute,
  typedUsername,
}: {
  entry: Record<string, unknown>;
  usernameAttribute: string;
  typedUsername: string;
}): { accountId: string; previousAccountIds: string[] } => {
  const wanted = usernameAttribute.trim().toLowerCase();
  const raw = Object.entries(entry).find(
    ([key]) => key.toLowerCase() === wanted,
  )?.[1];
  // Values of a multi-valued attribute have no order, so sort them.
  const values = (Array.isArray(raw) ? raw : [raw])
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value !== "" && value.length <= MAX_ACCOUNT_ID_LENGTH)
    .toSorted();
  const typed = typedUsername.trim().toLowerCase();
  const accountId = values[0] ?? typed;
  const known = [accountId, typed, typedUsername.toLowerCase(), ...values];
  return {
    accountId,
    previousAccountIds: [...new Set(known)]
      .filter((value) => value.length <= MAX_ACCOUNT_ID_LENGTH)
      .slice(0, 5),
  };
};

/** Single message for "user not found" AND "wrong password" (no enumeration). */
export const INVALID_CREDENTIALS_MESSAGE = "Username or password is not right.";

/** Shown when a page of another website sent the sign-in. */
export const FOREIGN_SIGN_IN_MESSAGE =
  "This sign-in came from another website. Sign in on the Checkstack login page.";

/** Shown while a username is temporarily throttled after repeated failures. */
export const TOO_MANY_ATTEMPTS_MESSAGE =
  "Too many failed sign-in attempts. Please wait a few minutes and try again.";

/**
 * Login request body. Both fields MUST be non-empty strings: a non-string
 * (array / object) username must never reach the filter builder, and an empty
 * password would turn the verification bind into an anonymous bind, which many
 * directories accept.
 */
export const ldapLoginBodySchema = z.object({
  username: z.string().min(1).max(512),
  password: z.string().min(1).max(4096),
  /**
   * Link intent from "Connect" (Settings > Profile > Sign-in methods): link
   * this directory account to the signed-in user instead of signing in.
   */
  linkIntent: z.string().min(1).max(200).optional(),
});

/**
 * Whether the directory refused the password (or the account's state), as
 * opposed to not answering: only that is a wrong password.
 */
export function isRefusedBind({ error }: { error: unknown }): boolean {
  return (
    error instanceof InvalidCredentialsError ||
    // Locked, disabled or expired accounts, as some directories report them.
    error instanceof ConstraintViolationError ||
    error instanceof UnwillingToPerformError ||
    error instanceof InappropriateAuthError
  );
}
