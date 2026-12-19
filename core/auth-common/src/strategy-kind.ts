import { z } from "zod";

/**
 * How the platform wires a sign-in method. Declared by the strategy, never
 * derived from its id:
 *
 * - `local-credential`: email and password accounts that better-auth itself
 *   stores and verifies. The platform turns on better-auth's
 *   `emailAndPassword` while the method is enabled, serves the sign-up, reset
 *   and change-password flows and lets administrators create password users.
 *   At most one strategy may have this kind.
 * - `oauth`: an OAuth 2.0 / OIDC identity provider better-auth drives
 *   (sign-in, callback and "Connect" are all better-auth endpoints). The
 *   strategy supplies the provider description (`oauth`), not an endpoint.
 * - `external`: the strategy plugin serves its own sign-in endpoint (LDAP, SAML,
 *   a custom protocol) and calls `upsertExternalUser` once it authenticated
 *   someone.
 */
export const authStrategyKindSchema = z.enum([
  "local-credential",
  "oauth",
  "external",
]);

export type AuthStrategyKind = z.infer<typeof authStrategyKindSchema>;

/**
 * The `account.providerId` better-auth writes and reads for email and password
 * accounts. It is a better-auth framework constant (not configurable), which is
 * why the one `local-credential` strategy must be registered under this id: an
 * account row's provider id is its sign-in method's id. Use this constant,
 * never the string, wherever the platform handles a password account.
 */
export const PASSWORD_ACCOUNT_PROVIDER_ID = "credential";

/** Whether an `account.providerId` is a better-auth email and password account. */
export function isPasswordAccountProvider({
  providerId,
}: {
  providerId: string;
}): boolean {
  return providerId === PASSWORD_ACCOUNT_PROVIDER_ID;
}
