import { REGISTRATION_CLOSED_CODE } from "@checkstack/auth-common";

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
 * Returns the refusal, or `undefined` when creation is allowed. It needs its
 * `code`: without one better-auth answers a first GitHub sign-in with raw JSON
 * instead of sending the browser to the sign-in error page.
 */
export function selfServiceUserCreationRefusal({
  anyUserExists,
  registrationAllowed,
}: {
  anyUserExists: boolean;
  registrationAllowed: boolean;
}): { code: string; message: string } | undefined {
  if (!anyUserExists) {
    return {
      code: "setup_not_done",
      message:
        "Checkstack is not set up yet. Open it in a browser and create the first administrator account.",
    };
  }
  if (!registrationAllowed) {
    return {
      code: REGISTRATION_CLOSED_CODE,
      message: "Registration is currently disabled. Please contact an administrator.",
    };
  }
  return undefined;
}
