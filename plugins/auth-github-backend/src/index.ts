import { createBackendPlugin } from "@checkstack/backend-api";
import {
  authStrategyExtensionPoint,
  type AuthStrategy,
} from "@checkstack/auth-backend-api";
import { builtInOAuthProvider } from "@checkstack/auth-backend-api/host";
import {
  defineForm,
  field,
  Versioned,
  migrationChain,
  secret,
  APP_DOC_SLUGS,
  docsPath,
} from "@checkstack/common";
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

const githubMigrations = migrationChain<z.infer<typeof _githubConfigV1>>({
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
});

export const githubStrategy: AuthStrategy<z.infer<typeof githubConfigV2>> = {
  // Persisted (config rows, `account.providerId`) and registered at GitHub as
  // the callback URL `/api/auth/callback/github`: it never changes.
  id: "github",
  kind: "oauth",
  label: "GitHub",
  description: "People sign in with their GitHub account.",
  icon: "Github",
  category: "social",
  order: 10,
  docsUrl: docsPath({ slug: APP_DOC_SLUGS.authenticationStrategies }),
  keywords: ["oauth", "git", "social login"],
  config: new Versioned({
    version: 2,
    schema: githubConfigV2,
    migrations: githubMigrations,
  }),
  // better-auth ships a GitHub provider; the strategy config is its options.
  oauth: builtInOAuthProvider(),
  // Both are optional in the form, but nobody can sign in without them.
  isConfigured: ({ config }) => Boolean(config.clientId && config.clientSecret),
  // Checks the format only: GitHub cannot verify an OAuth App without a sign-in.
  testConnection: ({ config }) => Promise.resolve(testGithubConfig({ config })),
  setup: ({ baseUrl }) => ({ urls: githubSetupUrls({ baseUrl }) }),
  adminInstructions: `
## GitHub OAuth App Setup

1. Go to [GitHub Developer Settings](https://github.com/settings/developers)
2. Click **New OAuth App**
3. Set **Homepage URL** to your Checkstack instance URL
4. Set **Authorization callback URL** to the callback URL listed on this page
5. Copy the **Client ID** and generate a **Client Secret**
`.trim(),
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

// The older versions are what stored rows may still hold; `scripts/stored-secret-schemas.test.ts`
// checks their secrets like the current one.
export { _githubConfigV1 as githubConfigV1, githubConfigV2 };
