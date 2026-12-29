import { z } from "zod";
import { defineSettings } from "@checkstack/common";
import { authAccess } from "./access";

/**
 * Platform-level registration settings: whether new people may create an
 * account themselves. `id` is the PERSISTED config id of the auth plugin's row.
 * The platform serves the get / update procedures and reloads authentication
 * when a change is saved; the (anonymous) `getRegistrationStatus` stays a
 * hand-written read for the sign-in page.
 *
 * Off for a new installation. One from before 1.0 that never saved the setting
 * had it on; the auth backend stores that at its first start
 * (`settleRegistration`), so an upgrade changes nothing.
 */
export const registrationSettings = defineSettings({
  id: "platform.registration",
  version: 1,
  schema: z.object({
    allowRegistration: z
      .boolean()
      .default(false)
      .describe(
        "When on, anyone who can open Checkstack can create an account and gets the Viewer role. This also covers the first sign-in through a method such as GitHub, LDAP or SAML. When off, only people who already have an account can sign in.",
      ),
    allowPasswordForProviderUsers: z
      .boolean()
      .default(false)
      .describe(
        "When on, somebody who signs in through a provider such as LDAP, SAML or GitHub can add a password with Forgot password. That password keeps working after the provider removes them.",
      ),
  }),
  default: { allowRegistration: false, allowPasswordForProviderUsers: false },
  access: authAccess.registration,
  names: { get: "getRegistrationSettings", update: "setRegistrationStatus" },
  ai: {
    get: {
      title: "Get registration settings",
      description:
        "Get the platform registration settings, for example whether new users may sign up.",
    },
    update: {
      title: "Update registration settings",
      description:
        "Change the platform registration settings, for example whether new users may sign up. Reloads authentication to apply them.",
    },
  },
});
