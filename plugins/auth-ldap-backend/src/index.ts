import {
  createBackendPlugin,
  coreServices,
  withTrustCheckstackCertificates,
} from "@checkstack/backend-api";
import { pluginMetadata } from "./plugin-metadata";
import {
  authStrategyExtensionPoint,
  isForeignSignInRequest,
  linkPendingResponse,
  redirectToAuthError,
  signInErrorMessage,
  resolveClientIp,
  trustedProxyHopsFromEnv,
  type AuthStrategy,
} from "@checkstack/auth-backend-api";
import {
  AuthApi,
  LDAP_PLACEHOLDER_EMAIL_DOMAIN,
  LINK_INTENT_BROWSER_MISMATCH_MESSAGE,
  type BoundLinkIntent,
} from "@checkstack/auth-common";
import { z } from "zod";
import { Client as LdapClient, SizeLimitExceededError } from "ldapts";
import { hashPassword } from "better-auth/crypto";
import {
  buildLdapSearchFilter,
  extractGroups,
  FOREIGN_SIGN_IN_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  ldapAccountIds,
  ldapLoginBodySchema,
  TOO_MANY_ATTEMPTS_MESSAGE,
  isRefusedBind,
} from "./helpers";
import {
  countLabel,
  defineForm,
  field,
  Versioned,
  migrationChain,
  configString,
  configBoolean,
  configNumber,
  secret,
  APP_DOC_SLUGS,
  docsPath,
} from "@checkstack/common";
import { testLdapConfig } from "./test-connection";
import { buildLdapTlsOptions } from "./ldap-tls";

// LDAP Configuration Schema V1
const _ldapConfigV1 = z.object({
  enabled: configBoolean({})
    .default(false)
    .describe("Enable LDAP authentication"),
  url: configString({ "x-destination": true })
    .url()
    .default("ldaps://ldap.example.com:636")
    .describe("LDAP server URL (e.g., ldaps://ldap.example.com:636)"),
  bindDN: configString({})
    .optional()
    .describe(
      "Service account DN for searching (e.g., cn=admin,dc=example,dc=com)",
    ),
  bindPassword: secret().describe("Service account password").optional(),
  baseDN: configString({})
    .default("ou=users,dc=example,dc=com")
    .describe("Base DN for user searches (e.g., ou=users,dc=example,dc=com)"),
  searchFilter: configString({})
    .default("(uid={0})")
    .describe("LDAP search filter, {0} will be replaced with username"),
  usernameAttribute: configString({})
    .default("uid")
    .describe("The LDAP attribute that holds the username people sign in with."),
  attributeMapping: z
    .object({
      email: configString({})
        .default("mail")
        .describe("LDAP attribute for email address"),
      name: configString({})
        .default("displayName")
        .describe("LDAP attribute for display name"),
      firstName: configString({})
        .default("givenName")
        .describe("LDAP attribute for first name")
        .optional(),
      lastName: configString({})
        .default("sn")
        .describe("LDAP attribute for last name")
        .optional(),
    })
    .default({
      email: "mail",
      name: "displayName",
    })
    .describe("Map LDAP attributes to user fields"),
  tlsOptions: z
    .object({
      rejectUnauthorized: configBoolean({})
        .default(true)
        .describe("Reject unauthorized SSL certificates"),
      ca: secret()
        .describe("[textarea] Custom CA certificate (PEM format)")
        .optional(),
    })
    .default({ rejectUnauthorized: true })
    .describe("TLS/SSL configuration"),
  timeout: configNumber({})
    .default(5000)
    .describe("Connection timeout in milliseconds"),
  autoCreateUsers: configBoolean({})
    .default(true)
    .describe("Automatically create users on first login"),
  autoUpdateUsers: configBoolean({})
    .default(true)
    .describe("Update user attributes on each login"),
});

// LDAP Configuration Schema V2 (kept for migration type reference)
const _ldapConfigV2 = z.object({
  url: configString({ "x-destination": true })
    .url()
    .default("ldaps://ldap.example.com:636")
    .describe("LDAP server URL (e.g., ldaps://ldap.example.com:636)"),
  bindDN: configString({})
    .optional()
    .describe(
      "Service account DN for searching (e.g., cn=admin,dc=example,dc=com)",
    ),
  bindPassword: secret().describe("Service account password").optional(),
  baseDN: configString({})
    .default("ou=users,dc=example,dc=com")
    .describe("Base DN for user searches (e.g., ou=users,dc=example,dc=com)"),
  searchFilter: configString({})
    .default("(uid={0})")
    .describe("LDAP search filter, {0} will be replaced with username"),
  usernameAttribute: configString({})
    .default("uid")
    .describe("The LDAP attribute that holds the username people sign in with."),
  attributeMapping: z
    .object({
      email: configString({})
        .default("mail")
        .describe("LDAP attribute for email address"),
      name: configString({})
        .default("displayName")
        .describe("LDAP attribute for display name"),
      firstName: configString({})
        .default("givenName")
        .describe("LDAP attribute for first name")
        .optional(),
      lastName: configString({})
        .default("sn")
        .describe("LDAP attribute for last name")
        .optional(),
    })
    .default({
      email: "mail",
      name: "displayName",
    })
    .describe("Map LDAP attributes to user fields"),
  tlsOptions: z
    .object({
      rejectUnauthorized: configBoolean({})
        .default(true)
        .describe("Reject unauthorized SSL certificates"),
      ca: secret()
        .describe("[textarea] Custom CA certificate (PEM format)")
        .optional(),
    })
    .default({ rejectUnauthorized: true })
    .describe("TLS/SSL configuration"),
  timeout: configNumber({})
    .default(5000)
    .describe("Connection timeout in milliseconds"),
  autoCreateUsers: configBoolean({})
    .default(true)
    .describe("Automatically create users on first login"),
  autoUpdateUsers: configBoolean({})
    .default(true)
    .describe("Update user attributes on each login"),
});

// LDAP Configuration Schema V3 - Adds group-to-role mapping
const ldapConfigV3 = z.object({
  // The bind password goes here, so changing it asks for the password again.
  url: configString({ "x-destination": true })
    .url()
    .max(2048)
    .default("ldaps://ldap.example.com:636")
    .describe("LDAP server URL (e.g., ldaps://ldap.example.com:636)"),
  bindDN: configString({})
    .max(1024)
    .optional()
    .describe(
      "Service account DN for searching (e.g., cn=admin,dc=example,dc=com)",
    ),
  bindPassword: secret()
    .max(4096)
    .describe("Service account password")
    .optional(),
  baseDN: configString({})
    .max(1024)
    .default("ou=users,dc=example,dc=com")
    .describe("Base DN for user searches (e.g., ou=users,dc=example,dc=com)"),
  searchFilter: configString({})
    .max(1024)
    .default("(uid={0})")
    .describe("LDAP search filter, {0} will be replaced with username"),
  usernameAttribute: configString({})
    .max(128)
    .default("uid")
    .describe("The LDAP attribute that holds the username people sign in with."),
  attributeMapping: z
    .object({
      email: configString({})
        .max(128)
        .default("mail")
        .describe("LDAP attribute for email address"),
      name: configString({})
        .max(128)
        .default("displayName")
        .describe("LDAP attribute for display name"),
      firstName: configString({})
        .max(128)
        .default("givenName")
        .describe("LDAP attribute for first name")
        .optional(),
      lastName: configString({})
        .max(128)
        .default("sn")
        .describe("LDAP attribute for last name")
        .optional(),
    })
    .default({
      email: "mail",
      name: "displayName",
    })
    .describe("Map LDAP attributes to user fields"),
  // Group to Role Mapping
  groupMapping: z
    .object({
      enabled: configBoolean({})
        .default(false)
        .describe("Enable group-to-role mapping"),
      memberOfAttribute: configString({})
        .max(128)
        .default("memberOf")
        .describe("LDAP attribute containing group memberships"),
      mappings: z
        .array(
          z.object({
            directoryGroup: configString({})
              .min(1)
              .max(1024)
              .describe(
                "Directory group DN (e.g., cn=developers,ou=groups,dc=example,dc=com)",
              ),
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
        .describe("Role every LDAP user gets"),
    })
    .default({
      enabled: false,
      memberOfAttribute: "memberOf",
      mappings: [],
    })
    .describe("Map LDAP groups to Checkstack roles"),
  tlsOptions: z
    .object({
      rejectUnauthorized: configBoolean({})
        .default(true)
        .describe("Reject unauthorized SSL certificates"),
      ca: secret()
        .max(65_536)
        .describe("[textarea] Custom CA certificate (PEM format)")
        .optional(),
    })
    .default({ rejectUnauthorized: true })
    .describe("TLS/SSL configuration"),
  timeout: configNumber({})
    .int()
    .min(100)
    .max(120_000)
    .default(5000)
    .describe("Connection timeout in milliseconds"),
  autoCreateUsers: configBoolean({})
    .default(true)
    .describe("Automatically create users on first login"),
  autoUpdateUsers: configBoolean({})
    .default(true)
    .describe("Update user attributes on each login"),
});

// LDAP Configuration Schema V4 - Adds opt-in account linking by email.
const ldapConfigV4 = ldapConfigV3.extend({
  linkExistingAccountsByEmail: configBoolean({})
    .default(false)
    .describe(
      "Link LDAP logins to an existing Checkstack user with the same email address. " +
        "Only enable this if every email address in your directory is verified and " +
        "cannot be set by users themselves: whoever controls a directory entry with " +
        "an existing user's email would otherwise take over that account.",
    ),
});

// LDAP Configuration Schema V5 - Drops `linkExistingAccountsByEmail`: an LDAP
// login is never linked to an existing user by email anymore. Users who
// relied on it get an admin-approved link request instead (or Connect).
// Only metadata (sections, labels, help) is added on top: every field keeps the
// type, bounds and default it has in V3, so stored configs are unchanged.
const ldapV4Shape = ldapConfigV4.shape;
const LDAP_FORM_SECTIONS = [
      { id: "connection", title: "Connection", description: "The directory server Checkstack signs people in against." },
      {
        id: "auth",
        title: "Service account",
        description: "The account Checkstack uses to search the directory for users.",
      },
      {
        id: "users",
        title: "User lookup",
        description: "Where people are in the directory, how a username is found, and what happens when somebody signs in.",
      },
      {
        id: "groups",
        title: "Groups and roles",
        description: "Give people a Checkstack role from their directory groups.",
      },
      { id: "advanced", title: "Advanced", description: "Certificate checks and timeouts." },
    ] as const;

const ldapConfigV5 = defineForm(
  ldapConfigV4.omit({ linkExistingAccountsByEmail: true }).extend({
    url: field.ui(ldapV4Shape.url, {
      label: "Server URL",
      description: "LDAP server URL (e.g., ldaps://ldap.example.com:636)",
      placeholder: "ldaps://ldap.example.com:636",
      section: "connection",
    }),
    bindDN: field.ui(ldapV4Shape.bindDN, {
      label: "Bind DN",
      description: "Service account DN for searching (e.g., cn=admin,dc=example,dc=com)",
      help: { summary: "Leave empty when your directory allows anonymous searches." },
      placeholder: "cn=admin,dc=example,dc=com",
      section: "auth",
    }),
    bindPassword: field.ui(ldapV4Shape.bindPassword, {
      label: "Bind password",
      description: "Service account password",
      section: "auth",
    }),
    baseDN: field.ui(ldapV4Shape.baseDN, {
      label: "User base DN",
      description: "Base DN for user searches (e.g., ou=users,dc=example,dc=com)",
      placeholder: "ou=users,dc=example,dc=com",
      section: "users",
    }),
    searchFilter: field.ui(ldapV4Shape.searchFilter, {
      label: "Search filter",
      description: "LDAP search filter, {0} will be replaced with username",
      help: {
        summary:
          "Use (uid={0}) for OpenLDAP and (sAMAccountName={0}) for Active Directory. The filter must match one person only: a sign-in that matches several entries is refused.",
      },
      placeholder: "(uid={0})",
      section: "users",
    }),
    usernameAttribute: field.ui(ldapV4Shape.usernameAttribute, {
      label: "Username attribute",
      description:
        "The LDAP attribute that identifies a person. Use uid for OpenLDAP and sAMAccountName for Active Directory.",
      help: {
        summary:
          "Checkstack recognizes a returning person by this value, without regard to letter case. Choose an attribute that is unique and that people cannot change themselves. An entry without it is recognized by the name that was typed.",
      },
      placeholder: "uid",
      section: "users",
    }),
    attributeMapping: field.ui(ldapV4Shape.attributeMapping, {
      label: "Attribute mapping",
      description: "Map LDAP attributes to user fields",
      section: "users",
    }),
    autoCreateUsers: field.ui(ldapV4Shape.autoCreateUsers, {
      label: "Create users when they first sign in",
      description: "Somebody from the directory gets an account here when they sign in for the first time.",
      section: "users",
    }),
    autoUpdateUsers: field.ui(ldapV4Shape.autoUpdateUsers, {
      label: "Update users whenever they sign in",
      description: "Takes over the name and email from the directory whenever somebody signs in.",
      section: "users",
    }),
    groupMapping: field.ui(ldapV4Shape.groupMapping, {
      label: "Group to role mapping",
      description: "Map LDAP groups to Checkstack roles",
      section: "groups",
    }),
    tlsOptions: field.ui(ldapV4Shape.tlsOptions, {
      label: "TLS options",
      description: "TLS/SSL configuration",
      section: "advanced",
      advanced: true,
    }),
    timeout: field.ui(ldapV4Shape.timeout, {
      label: "Connection timeout",
      description: "Connection timeout in milliseconds",
      section: "advanced",
      advanced: true,
    }),
  }),
  { sections: LDAP_FORM_SECTIONS },
).schema;

// LDAP Configuration Schema V6 - Adds `tlsOptions.trustCheckstackCertificates`
// (the platform's Trusted certificates, merged with the system roots).
const ldapConfigV6 = defineForm(
  ldapConfigV5.extend({
    tlsOptions: field.ui(
      z
        .object({
          rejectUnauthorized: configBoolean({})
            .default(true)
            .describe("Reject unauthorized SSL certificates"),
          ca: secret()
            .max(65_536)
            .describe("[textarea] Custom CA certificate (PEM format)")
            .optional(),
          trustCheckstackCertificates: configBoolean({})
            .default(true)
            .describe(
              "Also trust the certificates added under Settings > Outbound network > Trusted certificates. The system root certificates stay trusted.",
            )
            .meta({ title: "Trust Checkstack's certificates" }),
        })
        .default({
          rejectUnauthorized: true,
          trustCheckstackCertificates: true,
        })
        .describe("TLS/SSL configuration"),
      {
        label: "TLS options",
        description: "TLS/SSL configuration",
        section: "advanced",
        advanced: true,
      },
    ),
  }),
  { sections: LDAP_FORM_SECTIONS },
).schema;

type LdapConfig = z.infer<typeof ldapConfigV6>;

/** The server the form starts from (the schemas' default for `url`). */
const EXAMPLE_LDAP_URL = "ldaps://ldap.example.com:636";

// LDAP Strategy Definition
const ldapMigrations = migrationChain<z.infer<typeof _ldapConfigV1>>({
    examples: [_ldapConfigV1.parse({ enabled: true })],
  })
    .step({
      description: "Migrate LDAP configuration to version 2",
      fromVersion: 1,
      toVersion: 2,
      migrate: (oldConfig: z.infer<typeof _ldapConfigV1>) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { enabled, ...rest } = oldConfig;
        return rest;
      },
    })
    .step({
      description: "Add group-to-role mapping configuration",
      fromVersion: 2,
      toVersion: 3,
      migrate: (oldConfig: z.infer<typeof _ldapConfigV2>) => ({
        ...oldConfig,
        groupMapping: {
          enabled: false,
          memberOfAttribute: "memberOf",
          mappings: [],
        },
      }),
    })
    .step({
      // Configs saved before the setting existed keep the historical behavior
      // (link by email). NEW configs get the schema default (false).
      description:
        "Add linkExistingAccountsByEmail (true for existing configs)",
      fromVersion: 3,
      toVersion: 4,
      migrate: (oldConfig: z.infer<typeof ldapConfigV3>) => ({
        ...oldConfig,
        linkExistingAccountsByEmail: true,
      }),
    })
    .step({
      // Email-based linking is gone for every strategy (an IdP or directory
      // entry asserting someone's email could take over their account).
      // Matching sign-ins now create an admin-approved link request.
      description: "Remove linkExistingAccountsByEmail (no email-based linking)",
      fromVersion: 4,
      toVersion: 5,
      migrate: (oldConfig: z.infer<typeof ldapConfigV4>) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { linkExistingAccountsByEmail, ...rest } = oldConfig;
        return rest;
      },
    })
    .step({
      description:
        "Add tlsOptions.trustCheckstackCertificates (enabled for existing configs)",
      fromVersion: 5,
      toVersion: 6,
      // IDEMPOTENT: an explicit choice is kept; only a missing field is set.
      migrate: (oldConfig: z.infer<typeof ldapConfigV5>) => ({
        ...oldConfig,
        tlsOptions: withTrustCheckstackCertificates(oldConfig.tlsOptions),
      }),
    });

const ldapStrategy: AuthStrategy<LdapConfig> = {
  // Persisted (config rows, `account.providerId`): it never changes.
  id: "ldap",
  kind: "external",
  label: "LDAP",
  description: "People sign in with their company directory account.",
  icon: "Network",
  category: "directory",
  order: 30,
  docsUrl: docsPath({ slug: APP_DOC_SLUGS.authenticationStrategies }),
  keywords: ["directory", "active directory", "ad", "ldaps"],
  // Maps directory groups to roles on every sign-in.
  capabilities: { roleSync: true },
  config: new Versioned({
    version: 6,
    schema: ldapConfigV6,
    migrations: ldapMigrations,
  }),
  requiresManualRegistration: false,
  // Signed-in users can connect their directory account (Connect posts the
  // form with a `linkIntent`).
  supportsLinkIntent: true,
  // The form starts from an example server, which is not a directory of theirs.
  isConfigured: ({ config }) => config.url !== EXAMPLE_LDAP_URL,
  // Binds with the service account and runs the user search (a count only).
  testConnection: ({ config }) => testLdapConfig({ config }),
  clientFlow: {
    type: "form",
    target: "/api/auth-ldap/ldap/login",
    fields: [
      {
        name: "username",
        label: "Username",
        type: "text",
        placeholder: "Username",
        autocomplete: "username",
      },
      {
        name: "password",
        label: "Password",
        type: "password",
        placeholder: "Password",
        autocomplete: "current-password",
      },
    ],
  },
  adminInstructions: `
## LDAP Configuration

Configure LDAP authentication to allow users from your directory to sign in:

1. Enter your LDAP server **URL** (e.g., \`ldaps://ldap.example.com:636\`)
2. If your server requires bind authentication, provide **Bind DN** and **password**
3. Set the **Base DN** where user accounts are located
4. Configure the **search filter** to match usernames (e.g., \`(uid={0})\` or \`(sAMAccountName={0})\`)
5. Map **LDAP attributes** to user fields (email, name)

### Group to Role Mapping
Map LDAP groups to Checkstack roles for automatic role assignment:
1. Enable **Group to Role Mapping**
2. Set the **Member Of Attribute** (usually \`memberOf\`)
3. Add mappings from directory group DNs to Checkstack roles
4. Optionally set a **Default Role** for all LDAP users

> **Active Directory**: Use \`ldaps://\` with port 636, \`sAMAccountName\` for username, and \`userPrincipalName\` for email.
`.trim(),
};

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Register init logic for custom login endpoint
    env.registerInit({
      clients: { auth: AuthApi },
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
      },
      init: async ({ clients: { auth: authClient }, rpc, logger }) => {
        // Register the LDAP strategy
        const extensionPoint = env.getExtensionPoint(
          authStrategyExtensionPoint,
        );
        extensionPoint.register(ldapStrategy);

        logger.debug("[auth-ldap-backend] Initializing LDAP authentication...");

        // Create auth client once for reuse

        /**
         * A filter that matches several people cannot say who is signing in:
         * trying the password on one of them would sign in whoever the
         * directory happened to list first.
         */
        const refuseAmbiguous = ({ username }: { username: string }) => {
          logger.error(
            `LDAP sign-in refused: the user search filter matches more than one entry for "${username}". Make the filter match a unique attribute, or narrow the base DN.`,
          );
          return { success: false as const, reason: "error" as const };
        };

        // Helper function to authenticate against LDAP. `reason` separates a
        // credential failure (counted by the throttle, generic message) from
        // an operational error (directory unreachable, misconfiguration).
        const authenticateLdap = async ({
          ldapConfig,
          username,
          password,
        }: {
          ldapConfig: LdapConfig;
          username: string;
          password: string;
        }): Promise<
          | {
              success: true;
              userAttributes: Record<string, unknown>;
              accountId: string;
              previousAccountIds: string[];
            }
          | { success: false; reason: "invalid-credentials" | "error" }
        > => {
          try {
            // Create LDAP client
            const client = new LdapClient({
              url: ldapConfig.url.trim(),
              timeout: ldapConfig.timeout,
              tlsOptions: await buildLdapTlsOptions({
                url: ldapConfig.url,
                tlsOptions: ldapConfig.tlsOptions,
              }),
            });

            try {
              // Step 1: Bind with service account (if configured)
              if (ldapConfig.bindDN && ldapConfig.bindPassword) {
                await client.bind(ldapConfig.bindDN, ldapConfig.bindPassword);
              }

              // Step 2: Search for the user. The username is RFC 4515-escaped
              // so it can never alter the filter (wildcards / injection).
              const searchFilter = buildLdapSearchFilter({
                template: ldapConfig.searchFilter,
                username,
              });
              // Request all user attributes (*) plus the memberOf operational attribute
              // memberOf is not returned by default in most LDAP servers
              const searchAttributes = ["*"];
              if (
                ldapConfig.groupMapping?.enabled &&
                ldapConfig.groupMapping.memberOfAttribute
              ) {
                searchAttributes.push(
                  ldapConfig.groupMapping.memberOfAttribute,
                );
              }

              // Two entries are enough to know that the name is ambiguous.
              const searchResult = await client.search(ldapConfig.baseDN, {
                filter: searchFilter,
                scope: "sub",
                attributes: searchAttributes,
                sizeLimit: 2,
              });

              if (
                !searchResult.searchEntries ||
                searchResult.searchEntries.length === 0
              ) {
                // Same outcome as a wrong password (no user enumeration).
                return { success: false, reason: "invalid-credentials" };
              }

              if (searchResult.searchEntries.length > 1) {
                return refuseAmbiguous({ username });
              }

              const userEntry = searchResult.searchEntries[0];
              const userDN = userEntry.dn;

              // Step 3: Try to bind as the user to verify password
              const userClient = new LdapClient({
                url: ldapConfig.url.trim(),
                timeout: ldapConfig.timeout,
                tlsOptions: await buildLdapTlsOptions({
                url: ldapConfig.url,
                tlsOptions: ldapConfig.tlsOptions,
              }),
              });

              try {
                await userClient.bind(userDN, password);
              } catch (bindError) {
                // Only the directory refusing the password is a wrong
                // password. A timeout or a lost connection is not, and must
                // not count toward the lockout.
                if (!isRefusedBind({ error: bindError })) throw bindError;
                logger.debug(`LDAP bind failed for user ${userDN}:`, bindError);
                return { success: false, reason: "invalid-credentials" };
              } finally {
                await userClient.unbind();
              }

              // Step 4: Extract user attributes
              const attributes: Record<string, unknown> = {};
              for (const [key, value] of Object.entries(userEntry)) {
                if (typeof value === "string" || typeof value === "number") {
                  attributes[key] = value;
                } else if (Array.isArray(value) && value.length > 0) {
                  // Normalize memberOf attribute case and preserve arrays for group mapping
                  if (
                    ldapConfig.groupMapping?.enabled &&
                    ldapConfig.groupMapping.memberOfAttribute &&
                    key.toLowerCase() ===
                      ldapConfig.groupMapping.memberOfAttribute.toLowerCase()
                  ) {
                    attributes[ldapConfig.groupMapping.memberOfAttribute] =
                      value;
                  } else {
                    // Take first value for standard attributes like name/email
                    attributes[key] = value[0];
                  }
                }
              }

              return {
                success: true,
                userAttributes: attributes,
                ...ldapAccountIds({
                  entry: userEntry,
                  usernameAttribute: ldapConfig.usernameAttribute,
                  typedUsername: username,
                }),
              };
            } finally {
              await client.unbind();
            }
          } catch (error) {
            // More matches than asked for: some directories answer with the
            // error instead of the entries they found.
            if (error instanceof SizeLimitExceededError) {
              return refuseAmbiguous({ username });
            }
            logger.error("LDAP authentication error:", error);
            return { success: false, reason: "error" };
          }
        };

        // Helper function to create or update user via RPC
        const syncUser = async ({
          ldapConfig,
          accountId,
          previousAccountIds,
          ldapAttributes,
          linkIntent,
        }: {
          ldapConfig: LdapConfig;
          accountId: string;
          previousAccountIds: string[];
          ldapAttributes: Record<string, unknown>;
          linkIntent: BoundLinkIntent | undefined;
        }): Promise<
          | { outcome: "signed-in"; userId: string; email: string; name: string }
          | { outcome: "link-pending"; linkFlowToken: string }
        > => {
          // Extract user info from LDAP attributes
          const mapping = ldapConfig.attributeMapping;
          const directoryEmail = ldapAttributes[mapping.email] as
            | string
            | undefined;
          // No mail attribute: a placeholder that is never marked verified.
          const emailIsPlaceholder = !directoryEmail;
          const email =
            directoryEmail || `${accountId}@${LDAP_PLACEHOLDER_EMAIL_DOMAIN}`;

          // Build name from available attributes
          let name: string;
          if (ldapAttributes[mapping.name]) {
            name = ldapAttributes[mapping.name] as string;
          } else if (
            mapping.firstName &&
            mapping.lastName &&
            ldapAttributes[mapping.firstName] &&
            ldapAttributes[mapping.lastName]
          ) {
            name = `${ldapAttributes[mapping.firstName]} ${
              ldapAttributes[mapping.lastName]
            }`;
          } else {
            // A directory's account id is the login name people know.
            name = `${accountId}`;
          }

          // Extract groups and map to roles if enabled
          let syncRoles: string[] | undefined;
          let managedRoleIds: string[] | undefined;
          if (ldapConfig.groupMapping?.enabled) {
            const groups = extractGroups({
              ldapEntry: ldapAttributes,
              memberOfAttribute: ldapConfig.groupMapping.memberOfAttribute,
            });

            // Map groups to roles (case-insensitive comparison for DN matching)
            const mappedRoles = ldapConfig.groupMapping.mappings
              .filter((m) =>
                groups.some(
                  (g) => g.toLowerCase() === m.directoryGroup.toLowerCase(),
                ),
              )
              .map((m) => m.checkstackRole);

            // Add default role if configured
            if (ldapConfig.groupMapping.defaultRole) {
              mappedRoles.push(ldapConfig.groupMapping.defaultRole);
            }

            // Deduplicate roles
            syncRoles = [...new Set(mappedRoles)];

            // Collect all managed role IDs (all roles in mappings + default)
            // These are roles controlled by directory - will be removed if user leaves groups
            const allManagedRoles = ldapConfig.groupMapping.mappings.map(
              (m) => m.checkstackRole,
            );
            if (ldapConfig.groupMapping.defaultRole) {
              allManagedRoles.push(ldapConfig.groupMapping.defaultRole);
            }
            managedRoleIds = [...new Set(allManagedRoles)];

            if (syncRoles.length > 0) {
              logger.debug(
                `LDAP user ${email} matched ${countLabel({ count: groups.length, singular: "group" })}, assigning roles: ${syncRoles.join(", ")}`,
              );
            }
          }

          // Use RPC to upsert user (handles registration check, user/account creation)
          const hashedPassword = await hashPassword(crypto.randomUUID()); // Random password, won't be used

          const result = await authClient.upsertExternalUser({
            email,
            name,
            providerId: "ldap",
            accountId,
            previousAccountIds,
            // Whoever has an account signs in, whatever address the directory
            // gives; only an unknown person needs one created.
            createIfMissing: ldapConfig.autoCreateUsers,
            password: hashedPassword,
            autoUpdateUser: ldapConfig.autoUpdateUsers,
            syncRoles,
            managedRoleIds,
            linkIntent,
            emailIsPlaceholder,
          });

          // Unknown identity, email of an existing user: waiting for approval.
          if (result.outcome === "link-pending") {
            return { outcome: "link-pending" as const, linkFlowToken: result.linkFlowToken };
          }

          if (result.created) {
            logger.info(`Created new user from LDAP: ${email}`);
          } else if (ldapConfig.autoUpdateUsers) {
            logger.debug(`Updated LDAP user: ${email}`);
          }

          return { outcome: "signed-in" as const, userId: result.userId, email, name };
        };

        // Register custom HTTP handler for LDAP login
        // Path /ldap/login will resolve to /api/auth-ldap/ldap/login
        rpc.registerHttpHandler({
          handler: async (req: Request) => {
          try {
            // Only the login page may choose who this browser is signed in as.
            if (isForeignSignInRequest({ request: req })) {
              logger.warn(
                `Refused an LDAP sign-in sent by a page of another website (${req.headers.get("origin") ?? "no origin"}). If it was your own login page, check BASE_URL.`,
              );
              return redirectToAuthError({ message: FOREIGN_SIGN_IN_MESSAGE });
            }

            const parsedBody = ldapLoginBodySchema.safeParse(
              await req.json().catch(() => ({})),
            );
            if (!parsedBody.success) {
              return redirectToAuthError({ message: "Username and password are required" });
            }
            const { username, password, linkIntent } = parsedBody.data;

            // Load the config + the admin's enable toggle in one call. A
            // disabled strategy must never mint a session.
            const { config: rawConfig, enabled } =
              await authClient.getOwnStrategyConfig();
            if (!enabled) {
              return redirectToAuthError({ message: "Sign-in with LDAP is turned off." });
            }
            const ldapConfig = ldapConfigV6.parse(rawConfig);

            // Per-username throttle (shared across pods): generous enough that
            // a real user never hits it, but caps online password guessing.
            // The attempt is taken before the directory is asked, so parallel
            // attempts cannot pass the cap together.
            const throttle = await authClient.reserveLoginAttempt({
              subject: username,
            });
            if (!throttle.allowed) {
              logger.warn(`LDAP login throttled for username: ${username}`);
              return redirectToAuthError({ message: TOO_MANY_ATTEMPTS_MESSAGE });
            }

            // Authenticate with LDAP
            const authResult = await authenticateLdap({
              ldapConfig,
              username,
              password,
            });

            // Only a wrong password counts.
            if (authResult.success || authResult.reason === "error") {
              await authClient.releaseLoginAttempt({ subject: username });
            }

            if (!authResult.success) {
              if (authResult.reason === "invalid-credentials") {
                return redirectToAuthError({ message: INVALID_CREDENTIALS_MESSAGE });
              }
              return redirectToAuthError({ message: "LDAP authentication failed. Please try again later or contact an administrator.", });
            }

            // A Connect: the intent token alone proves nothing (anyone who
            // read it could submit their own directory credentials with it).
            // Bind it to THIS request, which must carry the browser session
            // that minted it, before linking anything.
            let boundIntent: BoundLinkIntent | undefined;
            if (linkIntent) {
              const bound = await authClient.bindLinkIntent({
                token: linkIntent,
                providerId: "ldap",
                cookieHeader: req.headers.get("cookie") ?? "",
              });
              if (bound.outcome !== "bound") {
                logger.warn(
                  `Refused an LDAP Connect for ${username} from a browser without the session that started it.`,
                );
                return redirectToAuthError({ message: LINK_INTENT_BROWSER_MISMATCH_MESSAGE });
              }
              boundIntent = { token: linkIntent, binding: bound.binding };
            }

            // Sync user to database
            const synced = await syncUser({
              ldapConfig,
              accountId: authResult.accountId,
              previousAccountIds: authResult.previousAccountIds,
              ldapAttributes: authResult.userAttributes,
              linkIntent: boundIntent,
            });
            // A link request: send the browser to the waiting page with its
            // link-flow cookie so the account owner can approve with a code.
            if (synced.outcome === "link-pending") {
              logger.info(
                `LDAP account ${username} matches an existing account by email; waiting for approval.`,
              );
              return linkPendingResponse({ linkFlowToken: synced.linkFlowToken });
            }
            const { userId, email, name } = synced;

            // Connect: the directory account is now linked to the signed-in
            // user. Keep their current session; do not mint another.
            if (linkIntent) {
              logger.info(`Connected LDAP account ${username} to user ${userId}`);
              return Response.json({ success: true, linked: true });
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
              `Created bridged session for LDAP user: ${email} (IP: ${ipAddress ?? "unknown"})`,
            );

            // Return user info and include the signed session cookies from better-auth
            // Each cookie must be set as a separate Set-Cookie header
            const headers = new Headers();
            for (const cookie of setCookies) {
              headers.append("Set-Cookie", cookie);
            }

            return Response.json(
              {
                success: true,
                user: {
                  id: userId,
                  email,
                  name,
                },
              },
              { headers },
            );
          } catch (error) {
            logger.error("LDAP login error:", error);
            return redirectToAuthError({
              message: signInErrorMessage({
                error,
                fallback: "Sign-in failed. Try again, or ask an administrator.",
              }),
            });
          }
        },
          path: "/ldap/login",
          // A user name and a password, read before anyone is signed in.
          maxBodyBytes: 64 * 1024,
        });

        logger.debug("✅ LDAP authentication initialized");
      },
    });
  },
});

// The older versions are what stored rows may still hold; `scripts/stored-secret-schemas.test.ts`
// checks their secrets like the current one.
export {
  _ldapConfigV1 as ldapConfigV1,
  _ldapConfigV2 as ldapConfigV2,
  ldapConfigV5,
  ldapConfigV6,
  ldapStrategy,
};
