import {
  createBackendPlugin,
  coreServices,
} from "@checkstack/backend-api";
import { pluginMetadata } from "./plugin-metadata";
import {
  authStrategyExtensionPoint,
  linkPendingResponse,
  redirectToAuthError,
  signInErrorMessage,
  resolveClientIp,
  trustedProxyHopsFromEnv,
  type AuthStrategy,
} from "@checkstack/auth-backend-api";
import {
  AuthApi,
  authRoutes,
  LINK_INTENT_BROWSER_MISMATCH_MESSAGE,
  LINK_INTENT_PARAM,
  type BoundLinkIntent,
} from "@checkstack/auth-common";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import * as samlify from "samlify";
import { installSamlSchemaValidator } from "./schema-validator";
import {
  answersAuthnRequest,
  assertionAddressProblem,
  assertionInResponseTo,
  assertionReplayKey,
  extractAttribute,
  extractGroups,
  fetchIdpMetadata,
  idpMetadataCacheKey,
  withSamlLinkBindingCleared,
  linkIntentFromRelayState,
  linkIntentRelayState,
  readLoginResponseRequestIds,
  readSamlLinkBinding,
  resolveAcsLinkIntent,
  samlLinkBindingCookieHeader,
  SAML_CLOCK_DRIFTS,
} from "./helpers";
import {
  resolveRoute,
  defineForm,
  field,
  Versioned,
  migrationChain,
  configString,
  configBoolean,
  secret,
  APP_DOC_SLUGS,
  docsPath,
  extractErrorMessage,
} from "@checkstack/common";
import { testSamlConfig } from "./test-connection";
import { resolveSamlBaseUrl, samlAcsUrl, samlSetupUrls } from "./urls";

// samlify rejects every login response until a schema validator is registered.
installSamlSchemaValidator();

// SAML Configuration Schema V1
const SAML_OFF_MESSAGE = "Sign-in with SAML is turned off.";
const SAML_NOT_FOR_US_MESSAGE =
  "Your identity provider sent a sign-in that is not for this Checkstack. Ask an administrator to check the audience (entity ID) and the ACS URL there.";

const _samlConfigV1 = z.object({
  // Identity Provider configuration
  idpMetadataUrl: configString({})
    .url()
    .optional()
    .describe(
      "Where Checkstack loads the metadata XML from. Leave it empty if you paste the XML itself.",
    ),
  idpMetadata: configString({})
    .optional()
    .describe("IdP metadata XML content (used if URL is not provided)"),
  idpEntityId: configString({})
    .optional()
    .describe("The name your identity provider uses for itself. Leave it empty to read it from the metadata."),
  idpSingleSignOnUrl: configString({})
    .url()
    .optional()
    .describe("IdP SSO URL (extracted from metadata if not provided)"),
  idpCertificate: secret()
    .optional()
    .describe("IdP X.509 certificate for signature validation (PEM format)"),

  // Service Provider configuration
  spEntityId: configString({})
    .default("checkstack")
    .describe("The name Checkstack uses for itself at your identity provider."),
  spPrivateKey: secret()
    .optional()
    .describe("SP private key for signing requests (PEM format)"),
  spCertificate: configString({})
    .optional()
    .describe("SP public certificate (PEM format)"),

  // Attribute mapping
  attributeMapping: z
    .object({
      email: configString({})
        .default(
          "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
        )
        .describe("SAML attribute for email address"),
      name: configString({})
        .default("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name")
        .describe("SAML attribute for display name"),
      firstName: configString({})
        .default(
          "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname",
        )
        .describe("SAML attribute for first name")
        .optional(),
      lastName: configString({})
        .default(
          "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname",
        )
        .describe("SAML attribute for last name")
        .optional(),
    })
    .default({
      email:
        "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
      name: "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name",
    })
    .describe("Map SAML attributes to user fields"),

  // Security options
  wantAssertionsSigned: configBoolean({})
    .default(true)
    .describe("Require signed SAML assertions"),
  signAuthnRequest: configBoolean({})
    .default(false)
    .describe("Sign authentication requests sent to IdP"),
});

// SAML Configuration Schema V2 - Adds group-to-role mapping
const samlConfigV2 = z.object({
  // Identity Provider configuration
  idpMetadataUrl: configString({})
    .url()
    .max(2048)
    .optional()
    .describe(
      "Where Checkstack loads the metadata XML from. Leave it empty if you paste the XML itself.",
    ),
  idpMetadata: configString({})
    .max(1_048_576)
    .optional()
    .describe("IdP metadata XML content (used if URL is not provided)"),
  idpEntityId: configString({})
    .max(1024)
    .optional()
    .describe("The name your identity provider uses for itself. Leave it empty to read it from the metadata."),
  idpSingleSignOnUrl: configString({})
    .url()
    .max(2048)
    .optional()
    .describe("IdP SSO URL (extracted from metadata if not provided)"),
  idpCertificate: secret()
    .max(65_536)
    .optional()
    .describe("IdP X.509 certificate for signature validation (PEM format)"),

  // Service Provider configuration
  spEntityId: configString({})
    .min(1)
    .max(1024)
    .default("checkstack")
    .describe("The name Checkstack uses for itself at your identity provider."),
  spPrivateKey: secret()
    .max(65_536)
    .optional()
    .describe("SP private key for signing requests (PEM format)"),
  spCertificate: configString({})
    .max(65_536)
    .optional()
    .describe("SP public certificate (PEM format)"),

  // Attribute mapping
  attributeMapping: z
    .object({
      email: configString({})
        .max(512)
        .default(
          "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
        )
        .describe("SAML attribute for email address"),
      name: configString({})
        .max(512)
        .default("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name")
        .describe("SAML attribute for display name"),
      firstName: configString({})
        .max(512)
        .default(
          "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname",
        )
        .describe("SAML attribute for first name")
        .optional(),
      lastName: configString({})
        .max(512)
        .default(
          "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname",
        )
        .describe("SAML attribute for last name")
        .optional(),
    })
    .default({
      email:
        "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
      name: "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name",
    })
    .describe("Map SAML attributes to user fields"),

  // Group to Role Mapping
  groupMapping: z
    .object({
      enabled: configBoolean({})
        .default(false)
        .describe("Enable group-to-role mapping"),
      groupAttribute: configString({})
        .max(512)
        .default("http://schemas.xmlsoap.org/claims/Group")
        .describe("SAML attribute containing group memberships"),
      mappings: z
        .array(
          z.object({
            directoryGroup: configString({})
              .min(1)
              .max(1024)
              .describe("Directory group name or DN"),
            checkstackRole: configString({
              "x-options-resolver": "roleOptions",
            })
              .min(1)
              .max(128)
              .describe("Checkstack role ID to assign"),
          }),
        )
        .max(500)
        .default([])
        .describe("Map directory groups to Checkstack roles"),
      defaultRole: configString({
        "x-options-resolver": "roleOptions",
      })
        .max(128)
        .optional()
        .describe("Role every SAML user gets"),
    })
    .default({
      enabled: false,
      groupAttribute: "http://schemas.xmlsoap.org/claims/Group",
      mappings: [],
    })
    .describe("Map SAML groups to Checkstack roles"),

  // Security options
  wantAssertionsSigned: configBoolean({})
    .default(true)
    .describe("Require signed SAML assertions"),
  signAuthnRequest: configBoolean({})
    .default(false)
    .describe("Sign authentication requests sent to IdP"),
});

// SAML Configuration Schema V3 - Adds opt-in account linking by email.
const samlConfigV3 = samlConfigV2.extend({
  linkExistingAccountsByEmail: configBoolean({})
    .default(false)
    .describe(
      "Link SAML logins to an existing Checkstack user with the same email address. " +
        "Only enable this if your IdP guarantees verified email addresses that users " +
        "cannot change themselves: whoever controls an IdP account with an existing " +
        "user's email would otherwise take over that account.",
    ),
});

// SAML Configuration Schema V4 - Drops `linkExistingAccountsByEmail`: a SAML
// login is never linked to an existing user by email anymore. Users who
// relied on it get an admin-approved link request instead (or Connect).
// Only metadata (sections, labels, help) is added on top: every field keeps the
// type, bounds and default it has in V2, so stored configs are unchanged.
const samlV3Shape = samlConfigV3.shape;
const samlConfigV4 = defineForm(
  samlConfigV3.omit({ linkExistingAccountsByEmail: true }).extend({
    idpMetadataUrl: field.ui(samlV3Shape.idpMetadataUrl, {
      label: "IdP metadata URL",
      description: "Where Checkstack loads the metadata XML from. Leave it empty if you paste the XML itself.",
      help: { summary: "Your identity provider publishes this as its SAML metadata or federation metadata URL." },
      placeholder: "https://idp.example.com/metadata",
      section: "idp",
    }),
    idpMetadata: field.ui(samlV3Shape.idpMetadata, {
      label: "IdP metadata XML",
      description: "IdP metadata XML content (used if URL is not provided)",
      section: "idp",
      advanced: true,
    }),
    idpEntityId: field.ui(samlV3Shape.idpEntityId, {
      label: "IdP entity ID",
      description: "The name your identity provider uses for itself. Leave it empty to read it from the metadata.",
      section: "idp",
      advanced: true,
    }),
    idpSingleSignOnUrl: field.ui(samlV3Shape.idpSingleSignOnUrl, {
      label: "IdP sign-on URL",
      description: "IdP SSO URL (extracted from metadata if not provided)",
      placeholder: "https://idp.example.com/sso",
      section: "idp",
      advanced: true,
    }),
    idpCertificate: field.ui(samlV3Shape.idpCertificate, {
      label: "IdP certificate",
      description: "IdP X.509 certificate for signature validation (PEM format)",
      section: "idp",
      advanced: true,
    }),
    spEntityId: field.ui(samlV3Shape.spEntityId, {
      label: "Service provider entity ID",
      description: "The name Checkstack uses for itself at your identity provider.",
      help: { summary: "Enter the same value as the audience or entity ID of this app in your identity provider." },
      section: "sp",
    }),
    spPrivateKey: field.ui(samlV3Shape.spPrivateKey, {
      label: "Signing private key",
      description: "SP private key for signing requests (PEM format)",
      section: "sp",
      advanced: true,
    }),
    spCertificate: field.ui(samlV3Shape.spCertificate, {
      label: "Signing certificate",
      description: "SP public certificate (PEM format)",
      section: "sp",
      advanced: true,
    }),
    attributeMapping: field.ui(samlV3Shape.attributeMapping, {
      label: "Attribute mapping",
      description: "Map SAML attributes to user fields",
      section: "users",
    }),
    groupMapping: field.ui(samlV3Shape.groupMapping, {
      label: "Group to role mapping",
      description: "Map SAML groups to Checkstack roles",
      section: "groups",
    }),
    wantAssertionsSigned: field.ui(samlV3Shape.wantAssertionsSigned, {
      label: "Require signed assertions",
      description: "Refuse a sign-in whose details your identity provider did not sign.",
      section: "security",
    }),
    signAuthnRequest: field.ui(samlV3Shape.signAuthnRequest, {
      label: "Sign sign-in requests",
      description: "Sign authentication requests sent to IdP",
      help: {
        summary:
          "Turn this on when your identity provider requires signed sign-in requests (Keycloak does by default), and add the signing private key and certificate under Service provider.",
      },
      section: "security",
    }),
  }),
  {
    sections: [
      {
        id: "idp",
        title: "Identity provider",
        description: "Where people sign in. Give the metadata URL, or fill in the details by hand.",
      },
      {
        id: "sp",
        title: "This application",
        description: "How Checkstack identifies itself to your identity provider.",
      },
      {
        id: "users",
        title: "User mapping",
        description: "Which SAML attributes carry a person's email and name.",
      },
      {
        id: "groups",
        title: "Groups and roles",
        description: "Give people a Checkstack role from their identity provider groups.",
      },
      {
        id: "security",
        title: "Security",
        description: "Signature requirements for assertions and requests.",
      },
    ],
  },
).schema;

type SamlConfig = z.infer<typeof samlConfigV4>;

const samlMigrations = migrationChain<z.infer<typeof _samlConfigV1>>({
    examples: [
      _samlConfigV1.parse({
        idpMetadataUrl: "https://idp.example.com/metadata",
      }),
    ],
  })
    .step({
      description: "Add group-to-role mapping configuration",
      fromVersion: 1,
      toVersion: 2,
      migrate: (oldConfig: z.infer<typeof _samlConfigV1>) => ({
        ...oldConfig,
        groupMapping: {
          enabled: false,
          groupAttribute: "http://schemas.xmlsoap.org/claims/Group",
          mappings: [],
        },
      }),
    })
    .step({
      // Configs saved before the setting existed keep the historical behavior
      // (link by email). NEW configs get the schema default (false).
      description:
        "Add linkExistingAccountsByEmail (true for existing configs)",
      fromVersion: 2,
      toVersion: 3,
      migrate: (oldConfig: z.infer<typeof samlConfigV2>) => ({
        ...oldConfig,
        linkExistingAccountsByEmail: true,
      }),
    })
    .step({
      // Email-based linking is gone for every strategy (an IdP asserting
      // someone's email could take over their account). Matching sign-ins now
      // create an admin-approved link request.
      description: "Remove linkExistingAccountsByEmail (no email-based linking)",
      fromVersion: 3,
      toVersion: 4,
      migrate: (oldConfig: z.infer<typeof samlConfigV3>) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { linkExistingAccountsByEmail, ...rest } = oldConfig;
        return rest;
      },
    });

/** Checkstack's own side of SAML; needs nothing from the identity provider. */
const createSp = ({ samlConfig }: { samlConfig: SamlConfig }) => {
  // Build the base URL from environment or request context
  const acsUrl = samlAcsUrl({ baseUrl: resolveSamlBaseUrl() });

  // Create Service Provider
  const spConfig: Parameters<typeof samlify.ServiceProvider>[0] = {
    entityID: samlConfig.spEntityId,
    assertionConsumerService: [
      {
        Binding: samlify.Constants.namespace.binding.post,
        Location: acsUrl,
      },
    ],
    wantAssertionsSigned: samlConfig.wantAssertionsSigned,
    authnRequestsSigned: samlConfig.signAuthnRequest,
    // A clock a few seconds apart must not refuse a fresh response.
    clockDrifts: SAML_CLOCK_DRIFTS,
    // `assertionAddressProblem` checks the audience, the recipient and the
    // destination of every sign-in, and also refuses a missing recipient, which
    // samlify only logs. samlify's own check must stay off: it refuses an
    // assertion that has a second confirmation for another endpoint.
    wantAudienceCheck: false,
  };

  if (samlConfig.spPrivateKey) {
    spConfig.privateKey = samlConfig.spPrivateKey;
  }
  if (samlConfig.spCertificate) {
    spConfig.signingCert = samlConfig.spCertificate;
  }

  return samlify.ServiceProvider(spConfig);
};

// SAML Strategy Definition
const samlStrategy: AuthStrategy<SamlConfig> = {
  // Persisted (config rows, `account.providerId`) and registered at the IdP
  // (the ACS URL): it never changes.
  id: "saml",
  kind: "external",
  label: "SAML SSO",
  description: "People sign in with their company account (SAML).",
  icon: "Building",
  category: "enterprise",
  order: 20,
  docsUrl: docsPath({ slug: APP_DOC_SLUGS.authenticationStrategies }),
  keywords: ["sso", "single sign-on", "okta", "microsoft entra id", "azure ad", "adfs", "onelogin", "identity provider"],
  // Maps IdP groups to roles on every sign-in.
  capabilities: { roleSync: true },
  config: new Versioned({
    version: 4,
    schema: samlConfigV4,
    migrations: samlMigrations,
  }),
  requiresManualRegistration: false,
  // Signed-in users can connect their IdP account: /saml/login?linkIntent=...
  // carries the intent through RelayState.
  supportsLinkIntent: true,
  clientFlow: {
    type: "redirect",
    target: "/api/auth-saml/saml/login",
  },
  // Every way to name the identity provider is optional; one of them is needed.
  isConfigured: ({ config }) =>
    Boolean(
      config.idpMetadata ||
        config.idpMetadataUrl ||
        (config.idpSingleSignOnUrl && config.idpCertificate),
    ),
  // Reads the IdP metadata (or the manual certificate) and reports its expiry.
  testConnection: ({ config }) => testSamlConfig({ config }),
  // The ACS and SP metadata URLs, built where the real sign-in builds them.
  setup: ({ baseUrl }) => ({ urls: samlSetupUrls({ baseUrl }) }),
  adminInstructions: `
## SAML SSO Configuration

Configure SAML 2.0 Single Sign-On to allow users to authenticate via your organization's Identity Provider:

### Option 1: Using IdP Metadata URL (Recommended)
1. Copy your IdP's metadata URL from your identity provider (Okta, Microsoft Entra ID, OneLogin, ADFS)
2. Paste it in the **IdP Metadata URL** field
3. Set your **SP Entity ID** (a unique identifier for this application)

### Option 2: Manual Configuration
1. Enter the **IdP SSO URL** from your identity provider
2. Paste the **IdP Certificate** (X.509 format, PEM encoded)
3. Set the **IdP Entity ID** if different from the SSO URL

### Service Provider Setup
Configure your IdP with the **SP Entity ID** you set below (default: \`checkstack\`) and the **ACS URL** and **SP metadata** URLs listed on this page.

### Attribute Mapping
Map SAML attributes from your IdP to user fields:
- **Email**: Usually \`http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress\`
- **Name**: Usually \`http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name\`

### Group to Role Mapping
Map SAML groups to Checkstack roles for automatic role assignment:
1. Enable **Group to Role Mapping**
2. Set the **Group Attribute** (the SAML claim containing group memberships)
3. Add mappings from directory groups to Checkstack roles
4. Optionally set a **Default Role** for all SAML users

> **Tip**: Most IdPs use standard claim URIs. Consult your IdP documentation for specific attribute names.
`.trim(),
};

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Register init logic for SAML endpoints
    env.registerInit({
      clients: { auth: AuthApi },
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        cacheManager: coreServices.cacheManager,
      },
      init: async ({
        clients: { auth: authClient },
        rpc,
        logger,
        cacheManager,
      }) => {
        // Register the SAML strategy
        const extensionPoint = env.getExtensionPoint(
          authStrategyExtensionPoint,
        );
        extensionPoint.register({
          ...samlStrategy,
          // Saving the method reads the metadata again, so an administrator can
          // pick up a change at the identity provider without waiting for the
          // cached copy to expire.
          onConfigChanged: async ({ config }) => {
            if (!config?.idpMetadataUrl) return;
            await metadataCache.delete(
              idpMetadataCacheKey({ url: config.idpMetadataUrl }),
            );
          },
        });

        logger.debug("[auth-saml-backend] Initializing SAML authentication...");

        // Create auth client once for reuse

        // Helper to create SP/IdP instances from current config
        // Note: Instances are created fresh per request to ensure config changes
        // propagate immediately across all horizontally scaled instances
        // Shared platform cache for fetched IdP metadata (keys are prefixed
        // with this plugin's id). Re-fetched per use: the active provider can
        // be swapped at runtime.
        const metadataCache = {
          get: <T>(key: string) =>
            cacheManager
              .getProvider()
              .get<T>({ key: `${pluginMetadata.pluginId}:${key}` }),
          set: <T>(key: string, value: T, ttlMs?: number) =>
            cacheManager
              .getProvider()
              .set<T>({ key: `${pluginMetadata.pluginId}:${key}`, value, ttlMs }),
          delete: (key: string) =>
            cacheManager
              .getProvider()
              .delete({ key: `${pluginMetadata.pluginId}:${key}` }),
        };

        const readSamlConfig = async (): Promise<SamlConfig | undefined> => {
          const { config, enabled } = await authClient.getOwnStrategyConfig();
          // Off or never set up: there may be no usable config to read.
          return enabled ? samlConfigV4.parse(config) : undefined;
        };

        const getSamlInstances = async ({
          samlConfig,
        }: {
          samlConfig: SamlConfig;
        }): Promise<{
          sp: samlify.ServiceProviderInstance;
          idp: samlify.IdentityProviderInstance;
        }> => {
          // Determine IdP metadata source
          let idpMetadata: string | undefined = samlConfig.idpMetadata;

          if (!idpMetadata && samlConfig.idpMetadataUrl) {
            // Fetch metadata from URL (cached, with a timeout)
            try {
              idpMetadata = await fetchIdpMetadata({
                url: samlConfig.idpMetadataUrl,
                cache: metadataCache,
              });
            } catch (error) {
              logger.error("Failed to fetch IdP metadata:", error);
              throw new Error("Failed to fetch IdP metadata from URL");
            }
          }

          // Create Identity Provider
          let idp: samlify.IdentityProviderInstance;
          if (idpMetadata) {
            idp = samlify.IdentityProvider({
              metadata: idpMetadata,
            });
          } else if (
            samlConfig.idpSingleSignOnUrl &&
            samlConfig.idpCertificate
          ) {
            idp = samlify.IdentityProvider({
              entityID: samlConfig.idpEntityId || samlConfig.idpSingleSignOnUrl,
              singleSignOnService: [
                {
                  Binding: samlify.Constants.namespace.binding.redirect,
                  Location: samlConfig.idpSingleSignOnUrl,
                },
              ],
              signingCert: samlConfig.idpCertificate,
            });
          } else {
            throw new Error(
              "IdP configuration incomplete: provide metadata URL/XML or manual SSO URL + certificate",
            );
          }

          return { sp: createSp({ samlConfig }), idp };
        };

        // Helper function to sync user via RPC
        const syncUser = async ({
          samlConfig,
          nameId,
          attributes,
          linkIntent,
        }: {
          samlConfig: SamlConfig;
          nameId: string;
          attributes: Record<string, unknown>;
          linkIntent: BoundLinkIntent | undefined;
        }): Promise<
          | { outcome: "signed-in"; userId: string; email: string; name: string }
          | { outcome: "link-pending"; linkFlowToken: string }
        > => {
          // Extract user info from SAML attributes
          const mapping = samlConfig.attributeMapping;
          const email =
            extractAttribute({ attributes, attributeName: mapping.email }) ||
            nameId;

          // Build name from available attributes
          let name: string;
          const extractedName = extractAttribute({
            attributes,
            attributeName: mapping.name,
          });
          if (extractedName) {
            name = extractedName;
          } else if (mapping.firstName && mapping.lastName) {
            const firstName = extractAttribute({
              attributes,
              attributeName: mapping.firstName,
            });
            const lastName = extractAttribute({
              attributes,
              attributeName: mapping.lastName,
            });
            name =
              firstName && lastName
                ? `${firstName} ${lastName}`
                : email.split("@")[0];
          } else {
            name = email.split("@")[0];
          }

          // Extract groups and map to roles if enabled
          let syncRoles: string[] | undefined;
          let managedRoleIds: string[] | undefined;
          if (samlConfig.groupMapping?.enabled) {
            const groups = extractGroups({
              attributes,
              groupAttribute: samlConfig.groupMapping.groupAttribute,
            });

            // Map groups to roles
            const mappedRoles = samlConfig.groupMapping.mappings
              .filter((m) => groups.includes(m.directoryGroup))
              .map((m) => m.checkstackRole);

            // Add default role if configured
            if (samlConfig.groupMapping.defaultRole) {
              mappedRoles.push(samlConfig.groupMapping.defaultRole);
            }

            // Deduplicate roles
            syncRoles = [...new Set(mappedRoles)];

            // Collect all managed role IDs (all roles in mappings + default)
            // These are roles controlled by directory - will be removed if user leaves groups
            const allManagedRoles = samlConfig.groupMapping.mappings.map(
              (m) => m.checkstackRole,
            );
            if (samlConfig.groupMapping.defaultRole) {
              allManagedRoles.push(samlConfig.groupMapping.defaultRole);
            }
            managedRoleIds = [...new Set(allManagedRoles)];

            if (syncRoles.length > 0) {
              logger.debug(
                `SAML user ${email} will be assigned roles: ${syncRoles.join(", ")}`,
              );
            }
          }

          // Use RPC to upsert user - always create/update SAML users
          const hashedPassword = await hashPassword(crypto.randomUUID());

          const result = await authClient.upsertExternalUser({
            email,
            name,
            providerId: "saml",
            accountId: nameId,
            password: hashedPassword,
            autoUpdateUser: true,
            syncRoles,
            managedRoleIds,
            linkIntent,
          });

          // Unknown identity, email of an existing user: waiting for approval.
          if (result.outcome === "link-pending") {
            return { outcome: "link-pending" as const, linkFlowToken: result.linkFlowToken };
          }

          if (result.created) {
            logger.info(`Created new user from SAML: ${email}`);
          } else {
            logger.debug(`Updated SAML user: ${email}`);
          }

          return { outcome: "signed-in" as const, userId: result.userId, email, name };
        };

        // SSO initiation endpoint: /saml/login
        rpc.registerHttpHandler({
          handler: async (req: Request) => {
          try {
            const samlConfig = await readSamlConfig();
            if (!samlConfig) return redirectToAuthError({ message: SAML_OFF_MESSAGE });
            const { sp, idp } = await getSamlInstances({ samlConfig });

            // A Connect from Settings > Profile carries its link intent
            // through the IdP as RelayState (request-scoped, echoed back to
            // the ACS).
            const linkIntent =
              new URL(req.url).searchParams.get(LINK_INTENT_PARAM) ?? undefined;
            const relayState = linkIntentRelayState({ linkIntent });

            // The intent travels in this URL, so it proves nothing by itself:
            // bind it to THIS browser, which must carry the session that
            // minted it, and hand the binding to the ACS in an HttpOnly
            // cookie. A forwarded link opened in someone else's browser is
            // refused here.
            let binding: string | undefined;
            if (linkIntent) {
              const bound = relayState
                ? await authClient.bindLinkIntent({
                    token: linkIntent,
                    providerId: "saml",
                    cookieHeader: req.headers.get("cookie") ?? "",
                  })
                : { outcome: "refused" as const };
              if (bound.outcome !== "bound") {
                logger.warn(
                  "Refused a SAML Connect from a browser without the session that started it.",
                );
                return redirectToAuthError({ message: LINK_INTENT_BROWSER_MISMATCH_MESSAGE });
              }
              binding = bound.binding;
            }

            // Create login request
            const { context, id: requestId } = sp.createLoginRequest(
              idp,
              "redirect",
              relayState ? { relayState } : undefined,
            );

            // Redirect to IdP. A Connect's cookie also pins the AuthnRequest
            // ID: the ACS accepts only the assertion answering it (N6).
            const headers = new Headers({ Location: context });
            if (binding) {
              headers.append(
                "Set-Cookie",
                samlLinkBindingCookieHeader({ link: { binding, requestId } }),
              );
            }
            return new Response(undefined, { status: 302, headers });
          } catch (error) {
            logger.error("SAML login initiation failed:", error);
            return redirectToAuthError({
              message: signInErrorMessage({
                error,
                fallback: "Sign-in could not start. Try again, or ask an administrator.",
              }),
            });
          }
        },
          path: "/saml/login",
        });

        // The Connect binding is single-use: every ACS answer clears it.
        // Assertion Consumer Service: /saml/acs
        const handleAcs = async (req: Request): Promise<Response> => {
          try {
            const samlConfig = await readSamlConfig();
            // A disabled strategy must never mint a session, even for an
            // otherwise valid (e.g. IdP-initiated) assertion.
            if (!samlConfig) return redirectToAuthError({ message: SAML_OFF_MESSAGE });
            const { sp, idp } = await getSamlInstances({ samlConfig });

            // Parse the POST body
            const formData = await req.formData();
            const samlResponse = formData.get("SAMLResponse");

            if (!samlResponse || typeof samlResponse !== "string") {
              return redirectToAuthError({ message: "Missing SAML response" });
            }

            // Parse and validate the SAML response
            const parseResult = await sp.parseLoginResponse(idp, "post", {
              body: { SAMLResponse: samlResponse },
            });

            if (!parseResult.extract) {
              return redirectToAuthError({ message: "Failed to parse SAML assertion" });
            }

            const { nameID, attributes } = parseResult.extract;

            if (!nameID) {
              return redirectToAuthError({ message: "Missing NameID in SAML assertion" });
            }

            // The signature proves who issued the assertion, not for whom.
            // Read the audience and recipient from the assertion the signature
            // covers, never from the document around it.
            const [, assertionXml] = samlify.SamlLib.verifySignature(
              parseResult.samlContent,
              {
                metadata: idp.entityMeta,
                signatureAlgorithm: idp.entitySetting.requestSignatureAlgorithm,
              },
            );
            const addressProblem = assertionXml
              ? assertionAddressProblem({
                  assertionXml,
                  responseXml: parseResult.samlContent,
                  spEntityId: samlConfig.spEntityId,
                  acsUrl: samlAcsUrl({ baseUrl: resolveSamlBaseUrl() }),
                })
              : "the response carries no signed assertion";
            if (!assertionXml || addressProblem) {
              logger.warn(`Refused a SAML sign-in: ${addressProblem}.`);
              return redirectToAuthError({ message: SAML_NOT_FOR_US_MESSAGE });
            }

            // Replay protection: a captured assertion must be usable exactly
            // once. The consumed key lives in shared Postgres until the
            // assertion's NotOnOrAfter, so a replay is caught on ANY pod.
            // InResponseTo is NOT enforced for a sign-in (that would break
            // IdP-initiated SSO), only for a Connect (below).
            const replayKey = assertionReplayKey({
              extract: parseResult.extract,
            });
            if (replayKey) {
              const { firstUse } = await authClient.consumeOneTimeId(replayKey);
              if (!firstUse) {
                logger.warn(
                  `Rejected replayed SAML assertion for NameID: ${nameID}`,
                );
                return redirectToAuthError({ message: "This SAML response has already been used. Please sign in again.", });
              }
            } else {
              logger.warn(
                "SAML assertion carries no validity window or session index; replay protection skipped.",
              );
            }

            // RelayState starting with the link prefix is a Connect;
            // anything else (an IdP-initiated target URL) is ignored. A
            // Connect completes only in the browser that started it: the one
            // holding the binding cookie `/saml/login` set after checking its
            // session. Without it the assertion links nothing and signs no
            // one in.
            const relayStateValue = formData.get("RelayState");
            const acsLink = resolveAcsLinkIntent({
              relayStateToken: linkIntentFromRelayState({
                relayState:
                  typeof relayStateValue === "string"
                    ? relayStateValue
                    : undefined,
              }),
              link: readSamlLinkBinding({
                cookieHeader: req.headers.get("cookie"),
              }),
              responseAnswers: (requestId) =>
                assertionInResponseTo({ assertionXml }).every(
                  (id) => id === requestId,
                ) &&
                answersAuthnRequest({
                  found: readLoginResponseRequestIds({
                    samlContent: parseResult.samlContent,
                  }),
                  requestId,
                }),
            });
            if (acsLink.kind === "refuse") {
              logger.warn(
                acsLink.reason === "browser"
                  ? `Refused a SAML Connect for NameID ${nameID}: the browser that posted the assertion did not start it.`
                  : `Refused a SAML Connect for NameID ${nameID}: the assertion does not answer the request this browser sent.`,
              );
              return redirectToAuthError({ message: LINK_INTENT_BROWSER_MISMATCH_MESSAGE });
            }
            const linkIntent: BoundLinkIntent | undefined =
              acsLink.kind === "connect"
                ? { token: acsLink.token, binding: acsLink.binding }
                : undefined;

            // Sync user to database
            const synced = await syncUser({
              samlConfig,
              nameId: nameID,
              attributes: attributes ?? {},
              linkIntent,
            });
            // A link request: send the browser to the waiting page with its
            // link-flow cookie so the account owner can approve with a code.
            if (synced.outcome === "link-pending") {
              logger.info(
                `SAML NameID ${nameID} matches an existing account by email; waiting for approval.`,
              );
              return linkPendingResponse({ linkFlowToken: synced.linkFlowToken });
            }
            const { userId, email } = synced;

            // Connect: the IdP account is now linked to the signed-in user.
            // Keep their session and return them to their sign-in methods.
            if (linkIntent) {
              logger.info(`Connected SAML NameID ${nameID} to user ${userId}`);
              return new Response(undefined, {
                status: 302,
                headers: {
                  Location: resolveRoute(authRoutes.routes.profileSection, {
                    section: "sign-in-methods",
                  }),
                },
              });
            }

            // Create session via RPC
            // This delegates cookie signing to the auth-backend (Better-Auth)
            const ipAddress = resolveClientIp({
              headers: req.headers,
              trustedProxyHops: trustedProxyHopsFromEnv(),
            });
            const userAgent = req.headers.get("user-agent") || undefined;

            const { setCookies } = await authClient.createSession({
              userId,
              ipAddress,
              userAgent,
            });

            logger.info(
              `Created bridged session for SAML user: ${email} (IP: ${ipAddress ?? "unknown"})`,
            );

            // Redirect to home with the signed session cookies from better-auth
            // Each cookie must be set as a separate Set-Cookie header
            const headers = new Headers({ Location: "/" });
            for (const cookie of setCookies) {
              headers.append("Set-Cookie", cookie);
            }

            return new Response(undefined, {
              status: 302,
              headers,
            });
          } catch (error) {
            // samlify's word for an assertion without a current bearer
            // confirmation, which `assertionAddressProblem` refuses as well.
            if (extractErrorMessage(error).includes("ERR_SUBJECT_UNCONFIRMED")) {
              logger.warn("Refused a SAML sign-in: the assertion has no current bearer confirmation.");
              return redirectToAuthError({ message: SAML_NOT_FOR_US_MESSAGE });
            }
            logger.error("SAML ACS error:", error);
            return redirectToAuthError({
              message: signInErrorMessage({
                error,
                fallback: "Sign-in failed. Try again, or ask an administrator.",
              }),
            });
          }
        };
        rpc.registerHttpHandler({
          handler: async (req: Request) =>
            withSamlLinkBindingCleared({ response: await handleAcs(req) }),
          path: "/saml/acs",
        }
        );

        // SP Metadata endpoint: /saml/metadata
        rpc.registerHttpHandler({
          handler: async () => {
          try {
            // Works while the method is still off: an administrator gives it to
            // the identity provider before switching SAML on.
            const { config } = await authClient.getOwnStrategyConfig();
            const metadata = createSp({
              samlConfig: samlConfigV4.parse(config),
            }).getMetadata();

            return new Response(metadata, {
              status: 200,
              headers: {
                "Content-Type": "application/xml",
              },
            });
          } catch (error) {
            logger.error("Failed to generate SP metadata:", error);
            return new Response("Failed to generate metadata", { status: 500 });
          }
        },
          path: "/saml/metadata",
        });

        logger.debug("✅ SAML authentication initialized");
      },
    });
  },
});

// The older versions are what stored rows may still hold; `scripts/stored-secret-schemas.test.ts`
// checks their secrets like the current one.
export { _samlConfigV1 as samlConfigV1, samlConfigV4, samlStrategy };
