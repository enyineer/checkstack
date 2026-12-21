import { createBackendPlugin } from "@checkstack/backend-api";
import {
  authStrategyExtensionPoint,
  type AuthStrategy,
} from "@checkstack/auth-backend-api";
import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

// The email and password method has no configuration of its own: better-auth
// stores and verifies the password accounts, the platform wires it up from the
// declared `kind`.
const credentialConfigV1 = z.object({});

/**
 * Its id is better-auth's own provider id for password accounts (the platform
 * checks a `local-credential` strategy uses it); `defaultEnabled` is what makes
 * a fresh install able to sign in before anything is configured.
 */
export const credentialStrategy: AuthStrategy<z.infer<typeof credentialConfigV1>> = {
  id: "credential",
  kind: "local-credential",
  label: "Email and password",
  description: "Traditional email and password authentication",
  icon: "KeyRound",
  category: "password",
  order: 0,
  keywords: ["password", "credentials", "email"],
  config: new Versioned({ version: 1, schema: credentialConfigV1 }),
  requiresManualRegistration: true,
  defaultEnabled: true,
};

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env
          .getExtensionPoint(authStrategyExtensionPoint)
          .register(credentialStrategy);
      },
    });
  },
});
