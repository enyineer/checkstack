import {
  createBackendPlugin,
  type AuthStrategy,
  migrationChain,
  secret,
} from "@checkstack/backend-api";
import { authStrategyExtensionPoint } from "@checkstack/auth-backend";
import { defineForm, field } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { githubSetupUrls, testGithubConfig } from "./test-config";

/**
 * GitHub OAuth configuration schema.
 * Follows better-auth GitHub provider requirements.
 */
const _githubConfigV1 = z.object({
  enabled: z.boolean().default(false),
  clientId: secret().describe("GitHub OAuth App Client ID").optional(),
  clientSecret: secret().describe("GitHub OAuth App Client Secret").optional(),
});

const githubConfigV2 = defineForm(
  z.object({
    clientId: field.ui(secret().max(512).optional(), {
      label: "Client ID",
      description: "GitHub OAuth App Client ID",
      help: {
        summary: "Shown at the top of your OAuth App page. In GitHub, open your account settings, then Developer settings, then OAuth Apps.",
      },
      section: "app",
    }),
    clientSecret: field.ui(secret().max(1024).optional(), {
      label: "Client secret",
      description: "GitHub OAuth App Client Secret",
      help: {
        summary: "On the same OAuth App page choose Generate a new client secret and copy it. It is shown only once.",
      },
      section: "app",
    }),
  }),
  {
    sections: [
      {
        id: "app",
        title: "GitHub OAuth app",
        description: "The OAuth App people sign in through.",
      },
    ],
  },
).schema;

const githubStrategy: AuthStrategy<z.infer<typeof githubConfigV2>> = {
  id: "github",
  displayName: "GitHub",
  description: "Sign in with GitHub",
  icon: "Github",
  configVersion: 2,
  configSchema: githubConfigV2,
  requiresManualRegistration: false,
  clientFlow: { type: "oauth" },
  // Checks the format only: GitHub cannot verify an OAuth App without a sign-in.
  test: ({ config }) => Promise.resolve(testGithubConfig({ config })),
  setupUrls: ({ baseUrl }) => githubSetupUrls({ baseUrl }),
  adminInstructions: `
## GitHub OAuth App Setup

1. Go to [GitHub Developer Settings](https://github.com/settings/developers)
2. Click **New OAuth App**
3. Set **Homepage URL** to your Checkstack instance URL
4. Set **Authorization callback URL** to the callback URL listed on this page
5. Copy the **Client ID** and generate a **Client Secret**
`.trim(),
  migrations: migrationChain<z.infer<typeof _githubConfigV1>>({
    examples: [
      _githubConfigV1.parse({
        enabled: true,
        clientId: "id",
        clientSecret: "secret",
      }),
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description: "Remove 'enabled' field from config (moved to meta config)",
    migrate: (oldConfig: z.infer<typeof _githubConfigV1>) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { enabled, ...rest } = oldConfig;
      return rest;
    },
  }),
};

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        const extensionPoint = env.getExtensionPoint(
          authStrategyExtensionPoint,
        );
        extensionPoint.register(githubStrategy);
      },
    });
  },
});

export { githubConfigV2 };
