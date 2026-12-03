/**
 * Gate for SELF-SERVICE user creation through better-auth (public
 * `sign-up/email` and first social sign-in). Admin-created users, onboarding
 * and external strategies (LDAP / SAML via `upsertExternalUser`) write the
 * user table directly and are not affected.
 *
 * - Before onboarding (no user exists yet) nobody may self-register: the first
 *   account must be the administrator created by the onboarding flow, or a
 *   stranger could claim the instance and permanently skip onboarding.
 * - Otherwise the platform registration toggle applies.
 *
 * Returns the refusal message, or `undefined` when creation is allowed.
 */
export function selfServiceUserCreationRefusal({
  anyUserExists,
  registrationAllowed,
}: {
  anyUserExists: boolean;
  registrationAllowed: boolean;
}): string | undefined {
  if (!anyUserExists) {
    return "Checkstack has not been set up yet. Complete the onboarding to create the first administrator.";
  }
  if (!registrationAllowed) {
    return "Registration is currently disabled. Please contact an administrator.";
  }
  return undefined;
}
