import {
  configString,
  migrationChain,
  secret,
  Versioned,
} from "@checkstack/backend-api";
import { z } from "zod";

/** v1 (up to this release): URL, static token, the prefix the old guess used. */
export const backstageConfigSchemaV1 = z.object({
  baseUrl: configString({})
    .url()
    .max(2048)
    .optional()
    .describe("Backstage instance base URL (e.g., https://backstage.example.com)"),
  token: secret()
    .max(4096)
    .optional()
    .describe("Backstage API access token for external service authentication"),
  defaultEntityPrefix: configString({})
    .max(256)
    .optional()
    .default("user:default/")
    .describe("Default entity prefix for user mapping (e.g., user:default/)"),
});
export type BackstageConfigV1 = z.infer<typeof backstageConfigSchemaV1>;

/**
 * v2: adds the optional sign-in client (Backstage 1.57+ `auth.staticClients`).
 * The old guess prefix is kept read-only for the one-time upgrade check; it no
 * longer decides where anything is sent.
 */
export const backstageConfigSchemaV2 = z.object({
  baseUrl: configString({})
    .url()
    .max(2048)
    .optional()
    .describe(
      "Backstage backend URL (e.g., https://backstage.example.com). Checkstack calls its notifications, catalog and auth APIs.",
    ),
  token: secret()
    .max(4096)
    .optional()
    .describe(
      "Static token from Backstage backend.auth.externalAccess, limited to the notifications and catalog plugins",
    ),
  oauthClientId: configString({})
    .max(256)
    .regex(/^(?!backstage$)[\w.-]+$/, {
      message: "Use a client id like checkstack. backstage is the audience of Backstage's own tokens.",
    })
    .optional()
    .describe(
      "Optional. Client id of Checkstack in Backstage auth.staticClients (e.g., checkstack). Enables Sign in with Backstage (1.57+).",
    ),
  oauthClientSecret: secret()
    .max(1024)
    .optional()
    .describe("Optional. Client secret of that static client, if it has one"),
  useClientIdMetadataDocument: z
    .boolean()
    .default(false)
    .describe(
      "Experimental (Backstage 1.48+). Without a static client, sign in through a Client ID Metadata Document that Checkstack serves. Backstage must allow its URL.",
    ),
  legacyEntityPrefix: configString({})
    .max(256)
    .optional()
    .describe(
      "Read-only: the prefix the previous release guessed user refs with. Used once to keep guesses the catalog confirms.",
    ),
});
export type BackstageConfig = z.infer<typeof backstageConfigSchemaV2>;

export const backstageConfig = new Versioned({
  version: 2,
  schema: backstageConfigSchemaV2,
  migrations: migrationChain<BackstageConfigV1>({
    examples: [
      backstageConfigSchemaV1.parse({
        baseUrl: "https://backstage.example.com",
        token: "tok",
        defaultEntityPrefix: "user:default/",
      }),
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description:
      "Keep the guess prefix as legacyEntityPrefix (upgrade check only); add the optional sign-in client",
    migrate: (old: BackstageConfigV1): BackstageConfig => {
      const { defaultEntityPrefix, ...rest } = old;
      return {
        ...rest,
        useClientIdMetadataDocument: false,
        ...(defaultEntityPrefix ? { legacyEntityPrefix: defaultEntityPrefix } : {}),
      };
    },
  }),
});

/** The v1 per-user settings; only read by the upgrade import. */
export const legacyUserConfigSchema = z.object({
  entityRef: z.string().max(512).optional(),
});
