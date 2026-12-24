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

/** Single message for "user not found" AND "wrong password" (no enumeration). */
export const INVALID_CREDENTIALS_MESSAGE = "Username or password is not right.";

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
