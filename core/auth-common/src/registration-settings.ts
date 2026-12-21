import { z } from "zod";
import { defineSettings } from "@checkstack/common";
import { authAccess } from "./access";

/**
 * Platform-level registration settings: whether new people may create an
 * account themselves. `id` is the PERSISTED config id of the auth plugin's row.
 * The platform serves the get / update procedures and reloads authentication
 * when a change is saved; the (anonymous) `getRegistrationStatus` stays a
 * hand-written read for the sign-in page.
 */
export const registrationSettings = defineSettings({
  id: "platform.registration",
  version: 1,
  schema: z.object({
    allowRegistration: z
      .boolean()
      .default(true)
      .describe(
        "When enabled, new users can create accounts. When disabled, only existing users can sign in.",
      ),
  }),
  default: { allowRegistration: true },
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
