import {
  configString,
  migrationChain,
  secret,
  Versioned,
} from "@checkstack/backend-api";
import { defineForm, field } from "@checkstack/common";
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
export const backstageConfigSchemaV2 = defineForm(
  z.object({
    baseUrl: field.ui(configString({}).url().max(2048).optional(), {
      label: "Backend URL",
      description:
        "Backstage backend URL (e.g., https://backstage.example.com). Checkstack calls its notifications, catalog and auth APIs.",
      placeholder: "https://backstage.example.com",
      section: "connection",
    }),
    token: field.ui(secret().max(4096).optional(), {
      label: "Access token",
      description:
        "Static token from Backstage backend.auth.externalAccess, limited to the notifications and catalog plugins",
      help: {
        summary:
          "Add an externalAccess entry of type static to app-config.yaml under backend.auth, scoped to the notifications and catalog plugins, and paste its token here.",
      },
      section: "auth",
    }),
    oauthClientId: field.ui(
      configString({})
        .max(256)
        .regex(/^(?!backstage$)[\w.-]+$/, {
          message: "Use a client id like checkstack. backstage is the audience of Backstage's own tokens.",
        })
        .optional(),
      {
        label: "Client ID",
        description:
          "Optional. Client id of Checkstack among the static auth clients in Backstage (e.g., checkstack). Enables Sign in with Backstage (1.57+).",
        placeholder: "checkstack",
        section: "signin",
      },
    ),
    oauthClientSecret: field.ui(secret().max(1024).optional(), {
      label: "Client secret",
      description: "Optional. Client secret of that static client, if it has one",
      section: "signin",
    }),
    useClientIdMetadataDocument: field.ui(z.boolean().default(false), {
      label: "Use a client ID metadata document",
      description:
        "Experimental (Backstage 1.48+). Without a static client, sign in through a Client ID Metadata Document that Checkstack serves. Backstage must allow its URL.",
      section: "signin",
      advanced: true,
    }),
    legacyEntityPrefix: field.ui(configString({}).max(256).optional(), {
      label: "Previous user prefix",
      description:
        "Read-only: the prefix the previous release guessed user refs with. Used once to keep guesses the catalog confirms.",
      section: "advanced",
      advanced: true,
    }),
  }),
  {
    sections: [
      { id: "connection", title: "Connection", description: "Where your Backstage backend lives." },
      { id: "auth", title: "Authentication", description: "How Checkstack calls the Backstage backend." },
      {
        id: "signin",
        title: "Sign in with Backstage",
        description: "Optional. Lets people prove which Backstage user they are.",
      },
      { id: "advanced", title: "Advanced", description: "Rarely needed settings kept for upgrades." },
    ],
  },
).schema;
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
