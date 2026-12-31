import { authStrategyRegistry } from "./config-registry";
import { authClientFlowSchema } from "./client-flow";
import { authStrategyKindSchema } from "./strategy-kind";
import {
  createClientDefinition,
  proc,
  lucideIconSchema,
  pluginIconSchema,
  ResourceIdSchema,
  TEAM_ROLES,
  registryConfig,
  registryMetaDtoSchema,
  connectionTestResultSchema,
  whenInput,
} from "@checkstack/common";
import { z } from "zod";
import { authAccess } from "./access";
import { projectCreatedApplicationForModel } from "./ai-projections";
import {
  mcpOAuthSettings,
  mcpWriteToolsPolicySchema,
} from "./mcp-oauth-settings";
import { registrationSettings } from "./registration-settings";
import { pluginMetadata } from "./plugin-metadata";
import {
  AccountLinkRequestSchema,
  BoundLinkIntentSchema,
  ConfirmLinkCodeResultSchema,
  IdentityAuditActionSchema,
  IdentityAuditEventSchema,
  LinkedSignInMethodSchema,
  LinkRequestStatusSchema,
  MyLinkRequestSchema,
  PendingLinkSchema,
  SendLinkCodeResultSchema,
} from "./account-linking";
import {
  ExplainAccessInputSchema,
  ExplainAccessOutputSchema,
} from "./explain-access";
import {
  CapabilityCatalogSchema,
  CustomRoleFieldsSchema,
  PreviewRoleChangeInputSchema,
  PreviewRoleChangeOutputSchema,
  RoleDtoSchema,
} from "./role-schemas";
import { RoleBasePresetSchema } from "./role-model";
import {
  accountSessionListSchema,
  revokeSessionInputSchema,
  revokeSessionOutputSchema,
  revokeAllSessionsOptionsSchema,
  revokeAllSessionsOutputSchema,
  oauthClientSummarySchema,
} from "./sessions";
import {
  createPersonalAccessTokenInputSchema,
  createPersonalAccessTokenOutputSchema,
  personalAccessTokenSchema,
  revokePersonalAccessTokenInputSchema,
  revokePersonalAccessTokenOutputSchema,
} from "./personal-access-tokens";

/**
 * A team's role on a resource: viewer (read), responder (read + operate),
 * editor (read + operate + manage), owner (editor + may share the resource).
 */
/**
 * One object. `*` stands for a whole resource type (the right to create it),
 * which only `setCreateGrant` changes.
 */
const ConcreteObjectIdSchema = ResourceIdSchema.refine((id) => id !== "*", {
  message: "\"*\" is not allowed here. Use setCreateGrant for the right to create.",
});

/** What runs as an application: asked before it is deleted. */
export const ApplicationUsageSchema = z.object({
  /** Only what the caller may read. */
  uses: z.array(
    z.object({
      /** What it is, e.g. "Automation". */
      kindLabel: z.string(),
      name: z.string(),
      /** Where it is changed. */
      href: z.string().optional(),
    }),
  ),
  /** How many more things use it that the caller may not see. */
  hiddenCount: z.number().int(),
  /** False when a plugin could not answer: more may use it than listed. */
  complete: z.boolean(),
});
export type ApplicationUsage = z.infer<typeof ApplicationUsageSchema>;

const TeamRoleSchema = z.enum(TEAM_ROLES);

/** What a team grant is checked against on a resource. */
const TeamActionSchema = z.enum(["read", "operate", "manage"]);

/** {@link TeamActionSchema} plus the owner-only `share`. */
const ObjectActionSchema = z.enum(["read", "operate", "manage", "share"]);

// Zod schemas for return types
const UserDtoSchema = z.object({
  id: ResourceIdSchema,
  email: z.string(),
  name: z.string(),
  roles: z.array(z.string()),
  /** Whether the address is proven (IdP sign-in asserted it, or an admin marked it). */
  emailVerified: z.boolean(),
  /** Admin-created and never signed in (first external sign-in may link). */
  invitedPending: z.boolean(),
  /** Set while an administrator has disabled the account. */
  disabled: z.boolean(),
});

const AccessRuleDtoSchema = z.object({
  id: ResourceIdSchema,
  description: z.string().optional(),
  /**
   * Whether an anonymous caller can actually USE this rule (a `public` procedure
   * requires it). The role editor uses this to warn/disable granting inert
   * permissions to the anonymous role. Absent/false => only authenticated
   * procedures need it, so granting it to the anonymous role has no effect.
   */
  anonymousUsable: z.boolean().optional(),
});

const StrategyDtoSchema = registryMetaDtoSchema.extend({
  /** Icon name, or the plugin's own `{ svg }` / `{ url }` logo. */
  icon: pluginIconSchema.optional(),
  /** How the platform wires the method; see `authStrategyKindSchema`. */
  kind: authStrategyKindSchema,
  enabled: z.boolean(),
  /** Whether it has every setting it needs to sign somebody in. */
  configured: z.boolean(),
  configVersion: z.number(),
  configSchema: z.record(z.string(), z.unknown()),
  config: z.record(z.string(), z.unknown()).optional(),
  /** The secret fields of `config` that hold a stored value (an edit form says "stored" only for these). */
  storedSecretFields: z.array(z.string()),
  adminInstructions: z.string().optional(),
  /** How many accounts are connected to this sign-in method (one grouped count). */
  userCount: z.number().int().nonnegative(),
  /** The URLs to register at the identity provider (callback, ACS, ...). */
  setupUrls: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      url: z.string(),
      description: z.string().optional(),
    }),
  ),
  /** Whether `testStrategy` can check a draft of this strategy. */
  testable: z.boolean(),
});

const EnabledStrategyDtoSchema = registryMetaDtoSchema.extend({
  icon: pluginIconSchema.optional(),
  kind: authStrategyKindSchema,
  requiresManualRegistration: z.boolean(),
  /** Absent for a local-credential method: the login page renders its own form. */
  clientFlow: authClientFlowSchema.optional(),
  /**
   * Whether a signed-in user can connect this method to their account from
   * Settings > Profile > Sign-in methods.
   */
  supportsConnect: z.boolean(),
});

/** One match of a resource search: the id plus how to show it. */
const ResourceSearchResultSchema = z.object({
  id: ResourceIdSchema,
  name: z.string(),
  /** A second line of context (the owning system, the environment). */
  subtitle: z.string().optional(),
  // closed-icon: a resolved resource shows a lucide glyph, not a plugin logo.
  icon: lucideIconSchema.optional(),
  /** Where the resource lives in the app (a frontend route). */
  url: z.string().optional(),
  archived: z.boolean().optional(),
});

const ResourceSearchOutputSchema = z.object({
  results: z.array(ResourceSearchResultSchema),
  /** How many resources match in total, when the owning plugin knows it. */
  total: z.number().int().nonnegative().optional(),
});

/** A sign-in strategy as the admin pages read it (`getStrategies`). */
export type AuthStrategyDto = z.infer<typeof StrategyDtoSchema>;

/** An enabled sign-in method as the login page reads it (`getEnabledStrategies`). */
export type EnabledAuthStrategyDto = z.infer<typeof EnabledStrategyDtoSchema>;

const RegistrationStatusSchema = z.object({
  allowRegistration: z.boolean(),
});

// Service-to-service schemas
const FindUserByEmailInputSchema = z.object({
  email: z.string().email().max(320),
});

const FindUserByEmailOutputSchema = z.object({ id: z.string() }).optional();

const UpsertExternalUserInputSchema = z.object({
  email: z.string().email().max(320),
  name: z.string().max(200),
  providerId: ResourceIdSchema,
  accountId: ResourceIdSchema,
  password: z.string().max(1024),
  autoUpdateUser: z.boolean().optional(),
  /** Role IDs to assign based on current directory group membership */
  syncRoles: z.array(z.string().max(200)).max(500).optional(),
  /** All role IDs that are managed by directory mappings (used to remove roles when user leaves groups) */
  managedRoleIds: z.array(ResourceIdSchema).max(500).optional(),
  /**
   * Link intent of a "Connect" the signed-in user started: the token (carried
   * through SAML RelayState or the LDAP connect form) plus the browser binding
   * from `bindLinkIntent`. When present the identity is linked to that user, or
   * the call fails; it never falls back to an ordinary sign-in. A Connect never
   * applies directory role sync or profile updates.
   */
  linkIntent: BoundLinkIntentSchema.optional(),
  /**
   * The strategy synthesized the email (e.g. LDAP without a mail attribute).
   * A placeholder is never marked verified.
   */
  emailIsPlaceholder: z.boolean().optional(),
  /**
   * Other ids an earlier version of the strategy may have stored for this same,
   * already authenticated identity (the LDAP plugin stored the name as it was
   * typed). Tried in order, without regard to letter case, only when
   * `accountId` itself is unknown; the found account then answers to
   * `accountId`. Never pass an id the directory did not confirm.
   */
  previousAccountIds: z.array(ResourceIdSchema).max(5).optional(),
  /**
   * `false` signs in only somebody who already has an account (or gets one
   * linked); an unknown person is refused instead of created.
   */
  createIfMissing: z.boolean().optional(),
});

const UpsertExternalUserOutputSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("signed-in"),
    userId: ResourceIdSchema,
    created: z.boolean(),
    /** The identity was bound to the user in this call (Connect or admin invite). */
    linked: z.boolean(),
  }),
  /**
   * The identity is unknown and its email matches an existing user: a link
   * request waits for approval. The strategy must NOT create a session; it
   * answers with `linkPendingResponse({ linkFlowToken })` from
   * `@checkstack/auth-backend`, which sets the link-flow cookie on the browser
   * so the owner of the existing account can approve with a code.
   */
  z.object({
    outcome: z.literal("link-pending"),
    /** Secret of the browser flow; travels only in an HttpOnly cookie. Never log it. */
    linkFlowToken: z.string().min(1),
  }),
]);

const CreateSessionInputSchema = z.object({
  userId: ResourceIdSchema,
  ipAddress: z.string().max(100).optional().nullable(),
  userAgent: z.string().max(1000).optional().nullable(),
});

const CreateCredentialUserInputSchema = z.object({
  email: z.string().email().max(320).describe("Email address, used to sign in."),
  name: z.string().min(1).max(200).describe("Display name."),
  password: z.string().min(1).max(1024).describe("Initial password."),
});

const CreateCredentialUserOutputSchema = z.object({
  userId: ResourceIdSchema,
});

// Auth RPC Contract with full metadata
export const authContract = {
  // ==========================================================================
  // ANONYMOUS ENDPOINTS (userType: "anonymous")
  // ==========================================================================

  getEnabledStrategies: proc({
    docs: {
      summary: "List the sign-in methods enabled on this instance (public, used by the login page)",
      description: "Anonymous so the login page can render before anyone is signed in. Returns only display metadata for each enabled strategy.",
    },
    operationType: "query",
    userType: "anonymous",
    access: [],
  }).output(z.array(EnabledStrategyDtoSchema)),

  getRegistrationStatus: proc({
    docs: {
      summary: "Report whether self-registration is currently allowed (public, used by the login page)",
      description: "Anonymous so the login and sign-up pages can decide whether to offer registration.",
    },
    operationType: "query",
    userType: "anonymous",
    access: [],
  }).output(RegistrationStatusSchema),

  getOnboardingStatus: proc({
    docs: {
      summary: "Report whether the first-run admin setup is still needed (public)",
      description: "Returns `needsOnboarding: true` until the first admin account exists. The setup wizard calls it before showing the first-admin form.",
    },
    operationType: "query",
    userType: "anonymous",
    access: [],
  }).output(z.object({ needsOnboarding: z.boolean() })),

  completeOnboarding: proc({
    docs: {
      summary: "Create the first admin account during first-run setup (public)",
      description: "Called once by the setup wizard on a fresh instance with the first admin's name, email and password.",
      sideEffects: [
        "Creates the first user with a password login and gives it the Admin role.",
      ],
      notes: [
        "Refused with FORBIDDEN once any user exists.",
        "The password must satisfy the platform password policy.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "anonymous",
    access: [],
  })
    .input(
      z.object({
        name: z.string().min(1).max(200).describe("Display name of the first admin."),
        email: z.string().email().max(320).describe("Email address of the first admin."),
        password: z.string().min(1).max(1024).describe("Password of the first admin."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  validateResetToken: proc({
    docs: {
      summary: "Check whether a password-reset token is still valid (public)",
      description: "Called by the reset-password page before it shows the new-password form. Returns `valid` and, when false, whether the token is `invalid` or `expired`.",
    },
    operationType: "query",
    userType: "anonymous",
    access: [],
  })
    .input(z.object({ token: z.string().min(1).max(128) }))
    .output(
      z.object({
        valid: z.boolean(),
        reason: z.enum(["invalid", "expired"]).optional(),
      }),
    ),

  // ==========================================================================
  // AUTHENTICATED ENDPOINTS (userType: "authenticated")
  // ==========================================================================

  // Public so ANONYMOUS callers also get their effective rules (the configurable
  // "anonymous" role's grants), not an empty set. The frontend gates nav/links
  // on these, so an anonymous visitor must see exactly what the anonymous role
  // is allowed - which an admin can change.
  getMyAccessRules: proc({
    ai: {
      label: "List my permissions",
      effect: "read",
      description:
        "List the access rule ids the current caller holds, plus whether they belong to any team. Use this to check what the caller is allowed to do before attempting a change.",
    },
    userType: "public",
    access: [],
  }).output(
    z.object({
      accessRules: z.array(z.string()),
      // Whether the caller is a member OR manager of at least one team. Lets the
      // frontend reveal the (self-scoping) Teams page/nav to a team-scoped user
      // who holds no global `auth.teams.read` rule. Anonymous callers get false.
      isInAnyTeam: z.boolean(),
      // Whether the caller MANAGES at least one team (not just a member). A
      // plain member can read their teams but not change them, so the Teams and
      // access settings page is revealed to managers only. Anonymous callers
      // get false.
      managesAnyTeam: z.boolean(),
    }),
  ),

  getCurrentUserProfile: proc({
    ai: {
      label: "Get current user profile",
      effect: "read",
      description:
        "Get the profile (id, name, email) of the user making this request.",
    },
    userType: "user",
    access: [],
  }).output(
    z.object({
      id: ResourceIdSchema,
      name: z.string(),
      email: z.string(),
      hasCredentialAccount: z.boolean(),
      /** Whether the email is proven (see `emailIsPlaceholder` for directory placeholders). */
      emailVerified: z.boolean(),
      /** The directory provided no email; the address is a synthesized placeholder. */
      emailIsPlaceholder: z.boolean(),
    }),
  ),

  updateCurrentUser: proc({
    ai: {
      label: "Update current user",
      effect: "mutate",
      description:
        "Change the name or email of the user making this request. Only the caller's own profile can be changed; use {{tool:auth.updateUserRoles}} for other users' roles.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        name: z.string().min(1).max(200).optional().describe("New display name."),
        email: z.string().email().max(320).optional().describe("New email address."),
      }),
    )
    .output(z.void()),

  // ==========================================================================
  // SESSIONS & CONNECTED APPS (self-service, always scoped to the caller)
  // ==========================================================================

  /**
   * Every way the caller's account is signed in: browser sessions and the
   * OAuth / MCP clients they authorized. The caller's own browser session is
   * marked `current`.
   */
  listMySessions: proc({
    docs: {
      summary: "List the caller's own browser sessions and connected OAuth clients",
      description: "Powers the account Sessions page. Includes IP address and device details, which is why agents do not call it.",
      notes: [
        "Scoped to the signed-in user; never returns another user's sessions.",
      ],
    },
    ai: {
      exclude:
        "Lists the caller's browser sessions with IP addresses and device details, which should not enter a model transcript. Users review their sign-ins on the Sessions page.",
    },
    operationType: "query",
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: {
      summary:
        "any signed-in user; the handler scopes the result to the caller's own " +
        "account (never another user's).",
    },
  }).output(accountSessionListSchema),

  /**
   * Revoke one of the caller's sign-ins. A browser session is deleted (and its
   * session-bound OAuth tokens with it); an OAuth client loses its consent AND
   * every access / refresh token it holds for the caller.
   */
  revokeMySession: proc({
    docs: {
      summary: "Sign out one of the caller's own sessions or revoke one OAuth client",
      sideEffects: [
        "Deletes the session (or the OAuth client's tokens for this user); that device is signed out immediately.",
      ],
      notes: [
        "An id that belongs to another account matches nothing and reports `revoked: false`.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Revokes sign-ins, possibly the very session or OAuth token the agent is running on. Users revoke sessions themselves on the Sessions page.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: {
      summary:
        "any signed-in user, for their OWN sessions only: an id belonging to " +
        "another account matches nothing and reports `revoked: false`.",
    },
  })
    .input(revokeSessionInputSchema)
    .output(revokeSessionOutputSchema),

  /**
   * "Sign out everywhere": revoke every browser session of the caller except
   * the one making the request, and (by default) every OAuth client grant.
   */
  revokeAllMyOtherSessions: proc({
    docs: {
      summary: "Sign the caller out of every other session",
      description: "Keeps the session making the request and revokes the rest, optionally including connected OAuth clients.",
      sideEffects: [
        "Deletes all of the caller's other browser sessions; with the OAuth option, also revokes their OAuth client tokens.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Revokes sign-ins, possibly the very session or OAuth token the agent is running on. Users revoke sessions themselves on the Sessions page.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: {
      summary:
        "any signed-in user, for their OWN account only; the session making " +
        "the request is kept.",
    },
  })
    .input(revokeAllSessionsOptionsSchema)
    .output(revokeAllSessionsOutputSchema),

  // ==========================================================================
  // PERSONAL ACCESS TOKENS (self-service, always scoped to the caller)
  // ==========================================================================

  /**
   * Mint a personal access token that acts as the caller with the caller's
   * live permissions. The full token is returned once.
   */
  createPersonalAccessToken: proc({
    docs: {
      summary: "Create a personal API token for the caller (shown once)",
      sideEffects: [
        "Creates a token for the caller; the plaintext is returned once and cannot be read again.",
      ],
      notes: [
        "Refused when the request itself is authenticated by a personal access token or an OAuth (MCP) token, so a token can never mint another token.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Mints a long-lived credential for the user's account. An agent must never create credentials; users create API tokens themselves under Settings > Personal > API tokens.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: {
      summary:
        "any signed-in user, for their OWN account only; refused when the " +
        "request itself is authenticated by a personal access token or an " +
        "OAuth (MCP) token, so a token can never mint another token.",
    },
  })
    .input(createPersonalAccessTokenInputSchema)
    .output(createPersonalAccessTokenOutputSchema),

  /** The caller's own personal access tokens (metadata only, never secrets). */
  listPersonalAccessTokens: proc({
    ai: {
      label: "List API tokens",
      effect: "read",
      description:
        "List the signed-in user's own personal access tokens (API tokens): name, prefix, expiry, last use and whether each is active, expired or revoked. Never returns token secrets.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: {
      summary:
        "any signed-in user; the handler scopes the result to the caller's " +
        "own tokens (never another user's).",
    },
  }).output(z.object({ tokens: z.array(personalAccessTokenSchema) })),

  /** Revoke one of the caller's own personal access tokens. */
  revokePersonalAccessToken: proc({
    ai: {
      label: "Revoke API token",
      effect: "destructive",
      names: {
        id: { noun: "access token", read: { procedure: "listPersonalAccessTokens", items: "tokens" } },
      },
      description:
        "Revoke one of the signed-in user's own personal access tokens (API tokens) by id from {{tool:auth.listPersonalAccessTokens}}. Anything using the token stops working immediately. Cannot be undone.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: {
      summary:
        "any signed-in user, for their OWN tokens only: an id belonging to " +
        "another account matches nothing and reports `revoked: false`.",
    },
  })
    .input(revokePersonalAccessTokenInputSchema)
    .output(revokePersonalAccessTokenOutputSchema),

  // ==========================================================================
  // USER MANAGEMENT (userType: "user" with access)
  // ==========================================================================

  getUsers: proc({
    ai: {
      label: "List users",
      effect: "read",
      description:
        "List all users with their roles and account details. Use this to find a user id for {{tool:auth.updateUserRoles}}, {{tool:auth.deleteUser}} or team membership changes; needs the user-read permission.",
      core: true,
    },
    userType: "user",
    access: [authAccess.users.read],
  })
    .input(
      z
        .object({
          /** Case-insensitive substring match on name or email. */
          query: z
            .string()
            .max(200)
            .optional()
            .describe("Case-insensitive match on name or email."),
          /** Maximum users to return (default: all). */
          limit: z
            .number()
            .int()
            .min(1)
            .max(500)
            .optional()
            .describe("Maximum users to return. Omit for all users."),
          includeDisabled: z
            .boolean()
            .optional()
            .describe("Also return disabled accounts. They are left out by default."),
        })
        .optional(),
    )
    .output(z.array(UserDtoSchema)),

  // Minimal user directory search for team management. Gated on `teams.read`
  // (NOT `users.read`) so a team manager — who needs to find users to add to
  // their team but is not a platform admin — can use it. Returns only
  // id/name/email, not full admin user data.
  searchUsers: proc({
    ai: {
      label: "Search users",
      effect: "read",
      description:
        "Search the user directory by name or email and return id, name and email. Use this to find a user id before adding them to a team with {{tool:auth.addUserToTeam}}; limited to team administrators.",
    },
    userType: "user",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a global `auth.teams.manage` admin, or a manager of at least one team; a " +
        "plain member with no management role is denied (the user directory is " +
        "reachable only by team administrators).",
    },
  })
    .input(
      z.object({
        query: z
          .string()
          .max(200)
          .describe("Name or email fragment to search for."),
      }),
    )
    .output(
      z.array(
        z.object({
          id: ResourceIdSchema,
          name: z.string(),
          email: z.string(),
        }),
      ),
    ),

  // Resolve opaque (resourceType, resourceId) grant rows to display names via
  // the owning plugin's registered resolver, so the Teams page can show a
  // team's grants by name instead of raw ids. Read-level (anyone viewing teams).
  resolveResourceNames: proc({
    ai: {
      label: "Look up names",
      effect: "read",
      description:
        "Resolve resource ids of one type (for example grant targets from {{tool:auth.listSubjectRelations}}) to their display names.",
    },
    userType: "user",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a global `auth.teams.read` holder resolves any id; anyone else only " +
        "gets names for resources granted to a team they are a member or " +
        "manager of (other ids are omitted). `missing` lists only ids in that " +
        "same scope that the owning plugin confirmed no longer exist.",
    },
  })
    .input(
      z.object({
        resourceType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        resourceIds: z.array(ResourceIdSchema)
          .max(500)
          .describe("Ids of the resources."),
      }),
    )
    .output(
      z.object({
        names: z.record(z.string(), z.string()),
        missing: z
          .array(z.string())
          .optional()
          .describe(
            "Requested ids the owning plugin confirmed no longer exist (a grant left on a deleted object). Absent when the type has no resolver or it failed.",
          ),
      }),
    ),

  // Search an owning plugin's resources of a type, for the "grant a team access
  // to a resource" picker on the Teams page. Gated on teams.manage — granting a
  // team access to a resource is an admin action.
  searchResources: proc({
    ai: {
      label: "Find something by name",
      effect: "read",
      description:
        "Search resources of a type by name to find the id for a team grant. Get valid resource types from {{tool:auth.getResourceKinds}}.",
    },
    userType: "user",
    access: [authAccess.teams.manage],
  })
    .input(
      z.object({
        resourceType: ResourceIdSchema,
        query: z.string().max(200).describe("Name fragment to search for."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Maximum results to return."),
      }),
    )
    .output(ResourceSearchOutputSchema),

  // The ONE picker endpoint behind every `field.resource` in a form: search
  // the resources of a type the CALLER may use at an action (read to point at
  // a resource, manage to change it), with paging, and resolve an existing
  // selection (kept visible, flagged when no longer accessible).
  pickResources: proc({
    ai: {
      label: "Find something to choose",
      effect: "read",
      description:
        "Search the resources of one type that the current user may pick in a form (systems, health checks, streams, ...), by name, a page at a time. Use it to find the id a config field expects. `action: \"manage\"` lists only resources the user may change, `action: \"operate\"` those the user may respond to. Get valid resource types from {{tool:auth.getResourceKinds}}.",
    },
    userType: "authenticated",
    access: [], // caller-scoped: handler authorizes per principal - see auth-backend pick-resources.ts
    accessNote: {
      summary:
        "a service sees every resource; a user or application sees the " +
        "resources its global rule for the action covers (except private ones " +
        "without a team role) plus those its teams hold a role on; anyone else " +
        "sees none. A `selected` id outside that scope is returned without its " +
        "name unless the caller may read it.",
    },
  })
    .input(
      z.object({
        resourceType: ResourceIdSchema.describe(
          "Resource type, as the resource kinds tool lists it (e.g. catalog.system).",
        ),
        action: z
          .enum(["read", "operate", "manage"])
          .default("read")
          .describe("read: resources the caller may view; operate: may respond to; manage: may change."),
        query: z.string().max(200).default("").describe("Name fragment to search for."),
        limit: z.number().int().min(1).max(50).default(20).describe("Page size."),
        offset: z.number().int().min(0).max(1000).default(0).describe("Results to skip."),
        selectedIds: z
          .array(ResourceIdSchema)
          .max(100)
          .default([])
          .describe("Ids already selected in the form, to resolve for display."),
        excludeIds: z
          .array(ResourceIdSchema)
          .max(500)
          .default([])
          .describe(
            "Ids the form rules out (the edited object itself, resources it already links); never offered.",
          ),
        withinParentIds: z
          .array(ResourceIdSchema)
          .max(100)
          .optional()
          .describe(
            "Only offer resources linked to one of these parents through the type's inheritance edge (e.g. the health checks assigned to a system id). An empty list offers nothing; a type without such a parent link offers nothing.",
          ),
      }),
    )
    .output(
      z.object({
        items: z.array(z.object({ id: ResourceIdSchema, name: z.string() })),
        hasMore: z.boolean(),
        selected: z.array(
          z.object({
            id: ResourceIdSchema,
            name: z.string().nullable().describe("Null when the caller may not read it."),
            accessible: z.boolean().describe("The caller may pick it at this action."),
          }),
        ),
      }),
    ),

  // Like searchResources, but for a caller who is not a platform admin: only the
  // resources the caller may SHARE with other teams (an Owner team role, or the
  // type's global manage rule). Backs the "add a system to this team" picker for
  // a team Owner. An admin (`auth.teams.manage`) gets every match.
  searchShareableResources: proc({
    ai: {
      label: "Find what you can share",
      effect: "read",
      description:
        "Search resources of a type by name, limited to the ones the caller may share with other teams (an Owner of the resource, or an administrator). Use it to find the id for {{tool:auth.writeRelation}}. Get valid resource types from {{tool:auth.getResourceKinds}}.",
    },
    userType: "user",
    access: [],
    accessNote: {
      summary:
        "an `auth.teams.manage` holder sees every match; everyone else only the " +
        "matches they may share (Owner team role on the resource, or the " +
        "resource type's global manage rule on a non-private resource).",
    },
  })
    .input(
      z.object({
        resourceType: ResourceIdSchema,
        query: z.string().max(200).describe("Name fragment to search for."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Maximum results to return."),
      }),
    )
    .output(ResourceSearchOutputSchema),

  setUserDisabled: proc({
    docs: {
      summary: "Disable or enable a user account",
      sideEffects: [
        "Disabling signs the user out at once on every instance and refuses every sign-in method, API token and connected AI tool of the account until it is enabled again. Nothing but the sessions is deleted.",
        "Enabling restores API tokens and connected AI tools, not the old sessions.",
      ],
      notes: [
        "You cannot disable yourself or the last administrator, and only an administrator can disable or enable an administrator (FORBIDDEN).",
      ],
      idempotent: true,
    },
    ai: {
      label: "Disable or enable user",
      effect: "destructive",
      description:
        "Disable a user account so it cannot sign in and its API tokens and connected AI tools stop working, or enable it again. Find the user id with {{tool:auth.getUsers}} (pass includeDisabled to find disabled accounts).",
    },
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
  })
    .input(z.object({ userId: ResourceIdSchema, disabled: z.boolean() }))
    .output(z.object({ disabled: z.boolean() })),

  listUserAccessTokens: proc({
    docs: {
      summary: "List another user's API tokens (admin)",
      description: "Names, dates and states of a user's personal access tokens. The tokens themselves are never stored or returned.",
    },
    ai: {
      label: "List a user's API tokens",
      effect: "read",
      description:
        "List the personal access tokens (API tokens) of one user: name, prefix, created, last used and expiry, never the token. Needs the manage-users permission; find the user id with {{tool:auth.getUsers}}.",
    },
    userType: "user",
    access: [authAccess.users.manage],
  })
    .input(z.object({ userId: ResourceIdSchema }))
    .output(z.object({ tokens: z.array(personalAccessTokenSchema) })),

  revokeUserAccessTokens: proc({
    docs: {
      summary: "Revoke API tokens of another user (admin)",
      sideEffects: [
        "Anything using a revoked token stops working immediately. Cannot be undone.",
        "Recorded in the identity audit log.",
      ],
      notes: ["Only an administrator can revoke an administrator's tokens (FORBIDDEN)."],
      idempotent: true,
    },
    ai: {
      label: "Revoke a user's API tokens",
      effect: "destructive",
      names: {
        tokenId: { noun: "access token", read: { procedure: "listUserAccessTokens", args: { userId: "userId" }, items: "tokens" } },
      },
      description:
        "Revoke one personal access token (API token) of a user, or all of them when no token id is given. Token ids come from {{tool:auth.listUserAccessTokens}}. Cannot be undone.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
  })
    .input(
      z.object({
        userId: ResourceIdSchema,
        tokenId: ResourceIdSchema.optional().describe("Omit to revoke every token of the user."),
      }),
    )
    .output(z.object({ revoked: z.number().int() })),

  deleteUser: proc({
    docs: {
      summary: "Delete a user account and its sessions",
      sideEffects: [
        "Deletes the user, their role memberships, sessions, sign-in accounts, personal access tokens, connected AI tools and the OAuth clients they registered in one transaction. Open browsers are signed out at once.",
        "API applications the user created keep working and are now listed as created by the caller.",
        "Emits the user-deleted hook so other plugins clean up their per-user data (notification preferences, theme, and so on).",
      ],
      notes: [
        "The last administrator cannot be deleted (FORBIDDEN); make another person an administrator first.",
        "You cannot delete your own account here, and only an administrator can delete an administrator (FORBIDDEN).",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete user",
      effect: "destructive",
      names: {
        id: { resource: "auth.users", noun: "user" },
      },
      description:
        "Permanently delete a user account and its memberships. Find the user id with {{tool:auth.getUsers}}.",
    },
    userType: "user",
    access: [authAccess.users.manage],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the user to delete, from auth.getUsers."),
      }),
    )
    .output(z.void()),

  createCredentialUser: proc({
    docs: {
      summary: "Create a username and password user (admin)",
      description: "Admin action that creates a local account with a password you supply. Use the other user tools to change roles of existing users.",
      sideEffects: [
        "Creates the user with a password login and the default Viewer role.",
      ],
      notes: [
        "The password must satisfy the platform password policy.",
        "Signing in with an email and a password must be turned on under Settings, Sign-in (BAD_REQUEST otherwise).",
      ],
      errors: [
        { code: "CONFLICT", when: "A user with this email already exists." },
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Takes a plaintext password as input, which would place credential material in the model transcript. Create password users in the admin UI; invite or manage existing users with the other auth tools.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
  })
    .input(CreateCredentialUserInputSchema)
    .output(CreateCredentialUserOutputSchema),

  updateUserRoles: proc({
    docs: {
      summary: "Replace the set of roles a user holds",
      description: "Sets the complete role list: roles you leave out are removed. Find role ids with `auth.getRoles`.",
      sideEffects: [
        "Replaces the user's role memberships and drops their cached roles.",
      ],
      notes: [
        "You cannot change your own roles.",
        "The anonymous role cannot be assigned.",
        "The last administrator cannot lose the Admin role.",
        "Without full admin rights you may only add roles whose rules you hold yourself, and never strip Admin from an administrator.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Update user roles",
      effect: "destructive",
      description:
        "Replace the full set of roles assigned to a user. Pass every role id the user should have afterwards; list roles with {{tool:auth.getRoles}} and users with {{tool:auth.getUsers}}. Callers cannot hand out access they do not hold themselves.",
      preview: {
        summary: "Replace the roles of {current.name}.",
        current: {
          procedure: "getUsers",
          args: {},
          match: { field: "id", input: "userId" },
          notFound: "No user has this id.",
        },
        diff: { roles: "roles" },
      },
    },
    userType: "user",
    access: [authAccess.users.manage],
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        userId: ResourceIdSchema
          .describe("Id of the user, from auth.getUsers."),
        roles: z
          .array(z.string().min(1).max(200))
          .max(200)
          .describe("Every role id the user should have afterwards."),
      }),
    )
    .output(z.void()),

  /**
   * Admin: every sign-in of one user (browser sessions + OAuth clients).
   * Gated on `users.manage`: sessions expose IP addresses and devices, and the
   * revoke counterparts below are account-level actions on another user.
   */
  listUserSessions: proc({
    docs: {
      summary: "List another user's sessions and OAuth clients (admin)",
      description: "Admin review of a user's active sign-ins, with IP addresses and device details.",
    },
    ai: {
      exclude:
        "Lists another user's sessions with IP addresses and device details, which should not enter a model transcript. Admins review them in the user management UI.",
    },
    operationType: "query",
    userType: "user",
    access: [authAccess.users.manage],
  })
    .input(z.object({ userId: ResourceIdSchema }))
    .output(accountSessionListSchema),

  /** Admin: revoke one browser session or OAuth client of any user. */
  revokeUserSession: proc({
    docs: {
      summary: "Sign out one session or OAuth client of any user (admin)",
      sideEffects: [
        "Deletes that session or revokes that OAuth client for the user; the device is signed out immediately.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Signs another user out (account security action). Admins revoke sessions in the user management UI.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
  })
    .input(revokeSessionInputSchema.extend({ userId: ResourceIdSchema }))
    .output(revokeSessionOutputSchema),

  /** Admin: sign a user out everywhere (all browser sessions, optionally all OAuth clients). */
  revokeAllUserSessions: proc({
    docs: {
      summary: "Sign a user out everywhere (admin)",
      sideEffects: [
        "Deletes all of the user's browser sessions; with the OAuth option, also revokes their OAuth client tokens.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Signs another user out (account security action). Admins revoke sessions in the user management UI.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
  })
    .input(revokeAllSessionsOptionsSchema.extend({ userId: ResourceIdSchema }))
    .output(revokeAllSessionsOutputSchema),

  // ==========================================================================
  // ROLE MANAGEMENT (userType: "user" with access)
  // ==========================================================================

  getRoles: proc({
    ai: {
      label: "List roles",
      effect: "read",
      description:
        "List all roles with their kind (preset, custom or anonymous), base preset, capabilities (added, removed and effective) and the access rules each grants. Presets (Viewer, Responder, Editor, Admin) are built in and read-only. Use this to find role ids for {{tool:auth.updateUserRoles}} or {{tool:auth.updateCustomRole}}.",
    },
    userType: "user",
    access: [authAccess.roles.read],
  }).output(z.array(RoleDtoSchema)),

  getCapabilities: proc({
    ai: {
      label: "List permissions",
      effect: "read",
      description:
        "List every capability on this instance, grouped by feature, with its level (view, operate, edit, admin), what it requires, whether guests may hold it, and the access rules it grants. Also returns the presets (Viewer, Responder, Editor, Admin) with their computed capability ids and the guest presets (for example Status overview). Use the ids to design a role with {{tool:auth.previewRoleChange}} and the role proposal tool.",
    },
    userType: "user",
    access: [authAccess.roles.read],
  }).output(CapabilityCatalogSchema),

  explainAccess: proc({
    ai: {
      label: "Explain access",
      effect: "read",
      description:
        "Explain why a user, application, guest, role or team can or cannot do something. The target is a capability (from {{tool:auth.getCapabilities}}), a procedure (<plugin id>.<procedure name>) with its input, or an object (type, id and action read, operate, manage or share). Returns allowed or denied with every source (role, the team's role on the object, the team's role on a system the object is attached to, public) and every blocker (private marker, missing rule, missing role), and when denied the smallest fix. Ids come from {{tool:auth.getUsers}}, {{tool:auth.getRoles}}, {{tool:auth.getTeams}} and {{tool:auth.getApplications}}. Use it before changing a role or a team grant.",
    },
    userType: "user",
    access: [],
    accessNote: {
      summary:
        "a caller may always explain THEMSELVES (their own user or application); " +
        "explaining anyone else needs `auth.roles.read` plus the read rule of that " +
        "principal type (`auth.users.read` for a user or application, " +
        "`auth.teams.read` for a team); a role or the guest needs `auth.roles.read` only.",
    },
  })
    .input(ExplainAccessInputSchema)
    .output(ExplainAccessOutputSchema),

  previewRoleChange: proc({
    ai: {
      label: "Preview role change",
      effect: "read",
      description:
        "Dry run of creating or changing a role. Pass roleId (from {{tool:auth.getRoles}}) to change a role, or omit it for a new custom role, plus the draft: basePreset, addedCapabilities, removedCapabilities, extraRules. Returns every validation issue at once (each with a path and a fix), the capabilities and rules gained and lost, how many users and applications are affected, and warnings (admin-level capabilities, guest role). Nothing is saved.",
    },
    userType: "user",
    access: [authAccess.roles.read],
  })
    .input(PreviewRoleChangeInputSchema)
    .output(PreviewRoleChangeOutputSchema),

  getAccessRules: proc({
    ai: {
      label: "List detailed permissions",
      effect: "read",
      description:
        "List every access rule that can be granted to a role, with descriptions. Use the ids when creating or updating a role.",
    },
    userType: "user",
    access: [authAccess.roles.read],
  }).output(z.array(AccessRuleDtoSchema)),

  createCustomRole: proc({
    docs: {
      summary: "Create a custom role from a preset plus capability changes",
      description: "Starts from a base preset, adds and removes capabilities and optionally adds raw access rules. Find presets and capabilities with `auth.getCapabilities`.",
      sideEffects: [
        "Stores the role and returns its id.",
      ],
      notes: [
        "You cannot grant authority you do not hold yourself.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create custom role",
      effect: "mutate",
      description:
        "Create a custom role from a base preset (none, viewer, responder, editor) plus added and removed capabilities from {{tool:auth.getCapabilities}}. Callers can only grant capabilities they hold themselves. Check the draft first with {{tool:auth.previewRoleChange}}.",
    },
    userType: "user",
    access: [authAccess.roles.manage],
  })
    .input(
      CustomRoleFieldsSchema.extend({
        name: z.string().min(1).max(100).describe("Role name."),
        description: z.string().max(500).optional().describe("What the role is for."),
      }),
    )
    .output(z.object({ id: ResourceIdSchema })),

  updateCustomRole: proc({
    docs: {
      summary: "Change a custom role's name, description or capabilities",
      sideEffects: [
        "Merges the capability changes into the role definition; users holding the role get the new rules.",
      ],
      notes: [
        "Fields you omit are left unchanged.",
        "You cannot grant authority you do not hold yourself.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Update custom role",
      effect: "destructive",
      names: {
        id: { resource: "auth.roles", noun: "role" },
      },
      description:
        "Change a custom role (or the Anonymous role): name, description, base preset, added and removed capabilities, extra rules. Fields you leave out keep their value; lists you send replace the current list. Presets (Viewer, Responder, Editor, Admin) are read-only. Read the role with {{tool:auth.getRoles}} and check the change with {{tool:auth.previewRoleChange}} first. Callers can only grant capabilities they hold themselves.",
    },
    userType: "user",
    access: [authAccess.roles.manage],
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the role, from auth.getRoles."),
        name: z.string().min(1).max(100).optional().describe("New role name."),
        description: z.string().max(500).optional().describe("New description."),
        basePreset: RoleBasePresetSchema.optional(),
        addedCapabilities: CustomRoleFieldsSchema.shape.addedCapabilities.unwrap().optional(),
        removedCapabilities: CustomRoleFieldsSchema.shape.removedCapabilities.unwrap().optional(),
        extraRules: CustomRoleFieldsSchema.shape.extraRules.unwrap().optional(),
      }),
    )
    .output(z.void()),

  deleteRole: proc({
    docs: {
      summary: "Delete a custom role",
      sideEffects: [
        "Deletes the role, its rule mappings and every user's membership of it in one transaction, then clears the cached roles.",
      ],
      notes: [
        "System roles cannot be deleted.",
        "You cannot delete a role you currently hold (platform administrators are exempt).",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No role has this id." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Delete role",
      effect: "destructive",
      names: {
        id: { resource: "auth.roles", noun: "role" },
      },
      description:
        "Permanently delete a role. Users holding it lose the access it granted. Find the role id with {{tool:auth.getRoles}}.",
    },
    userType: "user",
    access: [authAccess.roles.manage],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the role to delete, from auth.getRoles."),
      }),
    )
    .output(z.void()),

  // ==========================================================================
  // ACCOUNT LINKING & EMAIL VERIFICATION
  // ==========================================================================

  listMySignInMethods: proc({
    ai: {
      label: "List my sign-in methods",
      effect: "read",
      description:
        "List the sign-in methods (password, GitHub, LDAP, SAML, ...) connected to the caller's own account and when each was connected.",
    },
    userType: "user",
    access: [],
  }).output(z.object({ methods: z.array(LinkedSignInMethodSchema) })),

  createLinkIntent: proc({
    docs: {
      summary: "Start connecting a sign-in method to the caller's account",
      description:
        "Mints a short-lived, single-use token bound to the caller's session. The browser carries it through the external flow (SAML RelayState, the LDAP connect form); the strategy presents it to `upsertExternalUser`, which then links that identity to the caller.",
      sideEffects: ["Stores the SHA-256 of the token for 10 minutes."],
      idempotent: false,
    },
    ai: {
      exclude:
        "Browser-only step of the Connect flow: the token must travel through the identity provider in the user's browser, so an agent cannot complete it.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(
      z.object({
        providerId: ResourceIdSchema.describe(
          "Sign-in strategy id to connect (e.g. saml, ldap).",
        ),
      }),
    )
    .output(z.object({ token: z.string(), expiresAt: z.coerce.date() })),

  markEmailVerified: proc({
    docs: {
      summary: "Mark users' email addresses verified (admin, audited)",
      description:
        "For administrators who trust their directory: records the addresses as verified without waiting for each user's next company sign-in. Placeholders such as `name@ldap.local` are never verified. Each change is written to the identity audit log.",
      sideEffects: [
        "Sets the verified flag of each listed user and appends one audit event per user.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Mark email verified",
      effect: "mutate",
      description:
        "Mark one or more users' email addresses as verified (only when you trust the address, e.g. it comes from your company directory). Find user ids and their current verified state with {{tool:auth.getUsers}}. Placeholders like name@ldap.local are skipped. Audited.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
  })
    .route({ method: "POST" })
    .input(
      z.object({
        userIds: z
          .array(ResourceIdSchema)
          .min(1)
          .max(500)
          .describe("Ids of the users to mark verified, from auth.getUsers."),
      }),
    )
    .output(
      z.object({
        results: z.array(
          z.object({
            userId: ResourceIdSchema,
            outcome: z.enum([
              "verified",
              "already-verified",
              "placeholder",
              "not-found",
              "forbidden",
            ]),
          }),
        ),
      }),
    ),

  listAccountLinkRequests: proc({
    ai: {
      label: "List account link requests",
      effect: "read",
      description:
        "List account link requests: an external sign-in (LDAP, SAML, GitHub) whose email matches an existing user is never linked automatically; it waits here for an administrator to approve or deny with {{tool:auth.decideAccountLinkRequests}}.",
    },
    userType: "user",
    access: [authAccess.users.manage],
  })
    .input(
      z
        .object({
          status: LinkRequestStatusSchema.optional().describe(
            "Only requests in this state (default: all).",
          ),
          limit: z
            .number()
            .int()
            .min(1)
            .max(500)
            .optional()
            .describe("Maximum requests to return (default 200)."),
          ids: z.array(ResourceIdSchema).max(500).optional().describe("Only these requests."),
        })
        .optional(),
    )
    .output(z.object({ requests: z.array(AccountLinkRequestSchema) })),

  decideAccountLinkRequests: proc({
    docs: {
      summary: "Approve or deny account link requests (admin, audited)",
      description:
        "Approving links the external identity to the existing user, so it signs straight in from then on. Only approve when you know the person behind the external account is that user: the email alone proves nothing.",
      sideEffects: [
        "Approve: creates the account link and marks the request approved.",
        "Deny: marks the request denied; the same identity cannot re-open it until it expires.",
        "Appends one identity audit event per decided request.",
      ],
      notes: [
        "Per-id results: an expired, already decided or missing request is reported, not fatal.",
        "An administrator may approve a request that targets their own account.",
        "A caller without full administrator access cannot approve a request whose target user holds access rules the caller does not hold (outcome `forbidden`): approving would let whoever controls the external identity sign in as a more privileged user.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Decide account link requests",
      effect: "destructive",
      names: {
        ids: { noun: "link request", read: { procedure: "listAccountLinkRequests", args: { ids: "$ids" }, input: { limit: 500 }, items: "requests", label: "{current.assertedEmail}" } },
      },
      description:
        "Approve or deny pending account link requests from {{tool:auth.listAccountLinkRequests}}. Approve only when the operator confirms the external account belongs to the target user; a matching email is not proof. Returns a result per request.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
  })
    .route({ method: "POST" })
    .input(
      z.object({
        ids: z
          .array(ResourceIdSchema)
          .min(1)
          .max(200)
          .describe("Request ids from auth.listAccountLinkRequests."),
        decision: z
          .enum(["approve", "deny"])
          .describe("approve links the identity; deny rejects it."),
      }),
    )
    .output(
      z.object({
        results: z.array(
          z.object({
            id: ResourceIdSchema,
            outcome: z.enum([
              "approved",
              "denied",
              "not-found",
              "not-pending",
              "expired",
              "identity-owned-by-other-user",
              "forbidden",
            ]),
          }),
        ),
      }),
    ),

  getIdentityAuditLog: proc({
    ai: {
      label: "Get identity audit log",
      effect: "read",
      description:
        "Recent identity changes made by administrators or the break-glass CLI: emails marked verified, link requests approved or denied, sign-in methods connected.",
    },
    userType: "user",
    access: [authAccess.users.manage],
  })
    .input(
      z
        .object({
          limit: z
            .number()
            .int()
            .min(1)
            .max(500)
            .optional()
            .describe("Maximum events to return, newest first (default 100)."),
        })
        .optional(),
    )
    .output(z.object({ events: z.array(IdentityAuditEventSchema) })),

  /**
   * Record an identity audit event (service only). A plugin that changes an
   * identity through its own store (for example a Backstage admin-mapped link)
   * writes the same audit trail here, so it shows up in
   * `getIdentityAuditLog` with everything else.
   */
  recordIdentityAuditEvent: proc({
    docs: {
      summary: "Record an identity audit event (service only)",
      description:
        "Backend-to-backend call that appends one identity change to the durable audit trail: the actor, the action, the target user and free-form details.",
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        actorId: z.string().min(1).max(256),
        action: IdentityAuditActionSchema,
        targetUserId: z.string().min(1).max(255).optional(),
        details: z.record(z.string(), z.unknown()),
      }),
    )
    .output(z.object({ recorded: z.boolean() })),

  // --------------------------------------------------------------------------
  // Approve a link request yourself with a code (browser flow of the waiting
  // page). The pending sign-in is identified by an HttpOnly cookie that only
  // the browser that made the external sign-in holds; nothing in the input
  // names a request, a user or an address. These three are anonymous (the
  // person is not signed in yet), so they carry no AI exposure: an agent can
  // never hold the cookie, and the code is for the account owner alone.
  // --------------------------------------------------------------------------

  getPendingLinkByCode: proc({
    docs: {
      summary: "Show the pending sign-in of this browser (waiting page)",
      description:
        "Reads the link-flow cookie the external sign-in set and returns the sign-in method, the identity it asserted and the confirmed channels of the existing account a code can be sent to (masked). Returns `none` without the cookie or once the request is decided or expired; `none` with `denied: true` when the request was denied (\"This wasn't me\" or an administrator) while this browser was waiting. The waiting page polls it.",
      idempotent: true,
    },
    operationType: "query",
    userType: "anonymous",
    access: [],
  }).output(PendingLinkSchema),

  sendLinkCode: proc({
    docs: {
      summary: "Send a 6-digit code to a confirmed channel of the existing account",
      description:
        "Issues a verification code bound to the existing user the link request targets and delivers it to one of that account's confirmed channels (a verified email or a linked chat account), never to an address supplied by the new sign-in. The message names who is signing in, says not to share the code and links to the This wasn't me page.",
      sideEffects: [
        "Issues a code through coreServices.verification (purpose `auth.link-identity`), replacing an earlier code of this request.",
        "Delivers one message to the chosen channel.",
      ],
      notes: [
        "Rate limits come from the verification service: 5 codes per account and 3 per request per hour.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "anonymous",
    access: [],
  })
    .input(
      z.object({
        channelId: z
          .string()
          .min(1)
          .max(300)
          .describe("Channel id from getPendingLinkByCode."),
      }),
    )
    .output(SendLinkCodeResultSchema),

  confirmLinkCode: proc({
    docs: {
      summary: "Enter the code: link the sign-in to the existing account and sign in",
      description:
        "Confirms the code sent by sendLinkCode for the pending sign-in of this browser. A correct code connects the external identity to the existing account, marks the request approved by its owner, writes an identity audit event and signs the browser in.",
      sideEffects: [
        "Creates the account link and marks the link request approved (decided by `owner`).",
        "Appends a `link-request-approved-by-owner` identity audit event.",
        "Creates a session and sets its cookies; clears the link-flow cookie.",
      ],
      notes: [
        "Wrong codes, expiry and the guess lock come from the verification service.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "anonymous",
    access: [],
  })
    .input(
      z.object({
        code: z.string().min(1).max(32).describe("The 6-digit code."),
      }),
    )
    .output(ConfirmLinkCodeResultSchema),

  getMyLinkRequest: proc({
    docs: {
      summary: "Show a link request that targets the caller's own account",
      description:
        "Used by the This wasn't me page a link code message links to. Only the account the request targets can read it; any other caller gets NOT_FOUND.",
      idempotent: true,
    },
    ai: {
      exclude:
        "Part of the This wasn't me page a code message links to; the owner reviews and reports it in the browser.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  })
    .input(z.object({ requestId: ResourceIdSchema }))
    .output(MyLinkRequestSchema),

  reportLinkRequestNotMe: proc({
    docs: {
      summary: "This wasn't me: deny a link request that targets your account",
      description:
        "Denies a pending link request for the caller's own account, invalidates every pending browser flow of it (so an open code can no longer be entered) and records the report in the identity audit log. The same identity cannot re-open the request until it expires. Any other caller gets NOT_FOUND.",
      sideEffects: [
        "Marks the request denied (decided by the caller).",
        "Deletes the pending browser flows of the request.",
        "Appends a `link-request-reported-not-me` identity audit event.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Security report the account owner makes from a code message in the browser; an agent must not decide it on their behalf.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(z.object({ requestId: ResourceIdSchema }))
    .output(
      z.object({
        outcome: z.enum(["denied", "already-denied", "not-pending"]),
      }),
    ),

  // ==========================================================================
  // STRATEGY MANAGEMENT (userType: "user" with access)
  // ==========================================================================

  getStrategies: proc({
    ai: {
      label: "List sign-in methods",
      effect: "read",
      description:
        "List the authentication strategies (credential login, OAuth, LDAP, SAML and so on) with their enabled state, config schema and redacted config. Secret values are never returned.",
    },
    userType: "user",
    access: [authAccess.strategies],
  }).output(z.array(StrategyDtoSchema)),

  updateStrategy: proc({
    docs: {
      summary: "Enable, disable or configure a sign-in strategy",
      sideEffects: [
        "Saves the strategy configuration (when provided) and its enabled flag, then reloads the authentication stack.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No strategy has this id." },
        {
          code: "FORBIDDEN",
          when: "The caller is not a full administrator and changes the configuration of an external or OAuth method.",
        },
        {
          code: "BAD_REQUEST",
          when: "The server address changed but a stored secret (such as the bind password) was not entered again.",
        },
        {
          code: "PRECONDITION_FAILED",
          when: "Disabling would leave no administrator with a connected, enabled sign-in method (lockout guard). Connect another method first, or use the break-glass CLI.",
        },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update sign-in method",
      effect: "destructive",
      names: {
        id: { readable: true },
      },
      description:
        "Enable or disable an authentication strategy and optionally replace its configuration. Read the current state and schema with {{tool:auth.getStrategies}} first. Disabling is refused when no administrator would still have a connected, enabled sign-in method afterwards.",
    },
    userType: "user",
    access: [authAccess.strategies],
    accessNote: {
      summary:
        "Changing the configuration of an external or OAuth sign-in method needs full administrator rights, because it decides who gets in and with which roles. Other callers can only switch the method on or off. A stored secret has to be entered again when the server address changes.",
    },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Strategy id, from auth.getStrategies."),
        enabled: z.boolean().describe("Whether users can sign in with the strategy."),
        config: registryConfig({
          registry: authStrategyRegistry,
          typeField: "id",
          secretsKept: true,
        })
          .optional()
          .describe("Replacement configuration, shaped by the strategy's config schema."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  testStrategy: proc({
    docs: {
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
      summary: "Test a sign-in strategy configuration without saving it",
      description:
        "Runs the strategy's own connection check against a draft configuration: LDAP binds with the service account and runs the user search, SAML reads the identity provider metadata, GitHub checks the client id and secret format. A secret the draft leaves blank is taken from the stored configuration. Without `config` the stored configuration is tested.",
      notes: [
        "A failed check returns `ok: false` with the reason; only a bad request (unknown strategy, a strategy with no test, an invalid draft) is an error.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No strategy has this id." },
        { code: "BAD_REQUEST", when: "The strategy has no connection test." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Test sign-in method",
      effect: "mutate",
      names: {
        id: { readable: true },
      },
      description:
        "Check a draft configuration of a sign-in strategy (LDAP bind and user search, SAML metadata, GitHub credential format) without saving anything. Read the schema with {{tool:auth.getStrategies}} first; strategies with testable true can be tested. Pass no config to test the stored one.",
    },
    userType: "user",
    access: [authAccess.strategies],
    // Same rule as `updateStrategy`: sign-in methods are not team-scoped.
    instanceAccess: { by: "global" },
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Strategy id, from auth.getStrategies."),
        config: registryConfig({
          registry: authStrategyRegistry,
          typeField: "id",
          secretsKept: true,
        })
          .optional()
          .describe(
            "Draft configuration to test, shaped by the strategy's config schema. Omit to test the stored one.",
          ),
      }),
    )
    .output(connectionTestResultSchema),

  reloadAuth: proc({
    docs: {
      summary: "Re-initialize the authentication stack from the stored settings",
      description: "Plumbing call that rebuilds the auth strategies from configuration. Updating strategies or registration settings already triggers a reload, so you rarely call it directly.",
      sideEffects: [
        "Reloads the sign-in strategies; in-flight sign-ins may need to restart.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Pure plumbing that re-initializes the authentication stack; the settings and strategy updates already trigger a reload themselves, so there is nothing for an agent to decide.",
    },
    operationType: "mutation",
    userType: "user",
    access: [authAccess.strategies],
  }).output(z.object({ success: z.boolean() })),

  // ==========================================================================
  // REGISTRATION MANAGEMENT (userType: "user" with access)
  // ==========================================================================

  // The get / update procedures of the registration settings (`getRegistrationSettings`,
  // `setRegistrationStatus`) come from `registrationSettings`.
  ...registrationSettings.procedures,

  // ==========================================================================
  // AI PLATFORM: OAuth AS + MCP server settings (admin-gated)
  // ==========================================================================

  // `getMcpOAuthSettings` / `setMcpOAuthSettings` come from `mcpOAuthSettings`.
  ...mcpOAuthSettings.procedures,

  /** Admin: every OAuth client registered with the Authorization Server. */
  listOAuthClients: proc({
    docs: {
      summary: "List the OAuth clients registered against the MCP server (admin)",
      description: "Admin review of connected AI clients, each with its connected user count and last activity.",
    },
    ai: {
      exclude:
        "Admin security surface for OAuth client registrations. Admins review connected clients in the MCP server settings.",
    },
    operationType: "query",
    userType: "user",
    access: [authAccess.strategies],
  }).output(z.object({ clients: z.array(oauthClientSummarySchema) })),

  /**
   * Admin: delete an OAuth client entirely - every user's consents and tokens,
   * then the registration. The client must register again to reconnect.
   */
  deleteOAuthClient: proc({
    docs: {
      summary: "Delete an OAuth client with every user's consents and tokens (admin)",
      description: "Removes the client registration entirely; the client must register again to reconnect.",
      sideEffects: [
        "Revokes every token and consent the client holds for all users, then deletes the registration.",
      ],
      notes: [
        "Deleting the client the calling agent is connected through cuts off that agent.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Deletes an OAuth client and every token it holds, which could cut off the agent's own connection. Admins delete clients in the MCP server settings.",
    },
    operationType: "mutation",
    userType: "user",
    access: [authAccess.strategies],
  })
    .route({ method: "DELETE" })
    .input(z.object({ clientId: ResourceIdSchema }))
    .output(z.object({ deleted: z.boolean() })),

  /**
   * Whether the MCP server is on, for ANY signed-in user. Backs the "Connect an
   * AI agent" card on the profile page, so people who are not admins can find
   * out whether (and how) to connect their own agent. Exposes nothing beyond the
   * on/off switch: the admin-only settings stay behind `getMcpOAuthSettings`.
   */
  getMcpConnectionInfo: proc({
    ai: {
      label: "Get MCP connection info",
      effect: "read",
      description:
        "Check whether the Checkstack MCP server is enabled, so external agents such as Claude Code can connect to it, and read the admin ceiling on write tools (the most any connection may change). The user finds setup instructions under Profile, Connect an AI agent.",
    },
    userType: "user",
    access: [],
  }).output(
    z.object({
      enabled: z.boolean(),
      writeToolsCeiling: mcpWriteToolsPolicySchema,
    }),
  ),

  // ==========================================================================
  // INTERNAL SERVICE ENDPOINTS (userType: "service")
  // ==========================================================================

  /**
   * The admin cap on write tools over MCP (the `writeTools` setting). Read by
   * ai-backend's MCP handler on every tools/list and tools/call so the cap is
   * enforced from the shared config on every pod.
   */
  getMcpWriteToolsPolicy: proc({
    docs: {
      summary: "Read the admin cap on write tools exposed over MCP (service only)",
      description: "Service-to-service read for the AI backend, which enforces the cap on every MCP tool listing and tool call so it holds on all pods.",
    },
    operationType: "query",
    userType: "service",
    access: [],
    serviceScope: ["ai"],
  }).output(z.object({ writeTools: mcpWriteToolsPolicySchema })),

  grantApplicationRules: proc({
    docs: {
      summary: "Give service accounts a role holding the given access rules (service only)",
      description:
        "Backend-to-backend call for one-time upgrades: when a feature starts to require a permission, the accounts that already use the feature get a role that holds it. Creates the role if it does not exist and adds it to each account that does. Safe to repeat. Returns the accounts that were given the role.",
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    serviceScope: ["automation"],
  })
    .input(
      z.object({
        role: z.object({
          id: z.string().min(1).max(100),
          name: z.string().min(1).max(200),
          description: z.string().max(1000),
        }),
        applicationIds: z.array(z.string().min(1).max(256)).max(10_000),
        accessRuleIds: z.array(z.string().min(1).max(256)).min(1).max(100),
      }),
    )
    .output(z.object({ applicationIds: z.array(z.string()) })),

  getAnonymousAccessRules: proc({
    docs: {
      summary: "List the access rules granted to anonymous callers (service only)",
      description: "Service-to-service read used when authorizing a public (anonymous) request.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  }).output(z.array(z.string())),

  findUserByEmail: proc({
    docs: {
      summary: "Look up a user by email address (auth strategies only)",
      description: "Identity lookup for external sign-in strategies, restricted by service scope to `auth-*` plugins.",
    },
    operationType: "query",
    userType: "service",
    access: [],
    // Identity lookup for external auth strategies only.
    serviceScope: ["auth-*"],
  })
    .input(FindUserByEmailInputSchema)
    .output(FindUserByEmailOutputSchema),

  upsertExternalUser: proc({
    docs: {
      summary: "Create or update a user from an external identity provider (auth strategies only)",
      description: "Called by SSO and directory strategies after a successful external sign-in to create the user or refresh its profile. An unknown identity whose email matches an existing user is never linked by email: it creates a link request and returns `outcome: link-pending` with a browser-flow token (the account owner approves with a code, or an administrator approves), unless a link intent (Connect) is presented or the user is an admin invite that never signed in.",
      sideEffects: [
        "Creates the user or updates the existing profile.",
        "Marks the stored email verified when the IdP asserted exactly that address (never for placeholders).",
        "Records a link request and a pending browser flow (`link-pending`) for an unknown identity matching an existing user's email.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    serviceScope: ["auth-*"],
  })
    .input(UpsertExternalUserInputSchema)
    .output(UpsertExternalUserOutputSchema),

  bindLinkIntent: proc({
    docs: {
      summary: "Bind a Connect to the browser that started it (auth strategies only)",
      description:
        "Called by a sign-in strategy when the browser first hands it a link intent (SAML `/saml/login`, the LDAP connect form). Verifies that the request carries the live browser session that minted the intent and returns a one-time binding secret; `upsertExternalUser` refuses a link intent without it. The strategy keeps the binding in the same request (LDAP) or in an HttpOnly cookie for the identity provider's answer (SAML ACS). A link intent read from a URL, a log or a forwarded link is therefore useless in any other browser.",
      sideEffects: [
        "Stores the SHA-256 of the binding on the intent. An intent can be bound once.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    serviceScope: ["auth-*"],
  })
    .input(
      z.object({
        token: z.string().min(1).max(200),
        providerId: ResourceIdSchema,
        /** The `Cookie` header of the browser request that carried the intent. */
        cookieHeader: z.string().max(16_384),
      }),
    )
    .output(
      z.discriminatedUnion("outcome", [
        z.object({ outcome: z.literal("bound"), binding: z.string() }),
        z.object({ outcome: z.literal("refused") }),
      ]),
    ),

  createSession: proc({
    docs: {
      summary: "Mint a login session for a user (auth strategies only)",
      description: "Called by a sign-in strategy once it has authenticated someone. It can mint a session for any user id, so it is restricted by service scope to `auth-*` plugins.",
      sideEffects: [
        "Creates a session and returns the cookies to set.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    // Mints a login session for ANY user id: only auth strategies may call it.
    serviceScope: ["auth-*"],
  })
    .input(CreateSessionInputSchema)
    .output(
      z.object({ sessionId: ResourceIdSchema, setCookies: z.array(z.string()) }),
    ),

  getUserById: proc({
    docs: {
      summary: "Resolve a user's name and contact details by id (allowlisted backend plugins only)",
      description: "Used by notification delivery, catalog contacts, incident and maintenance notifications and auth strategies to turn a user id into a name and email.",
    },
    operationType: "query",
    userType: "service",
    access: [],
    // Exactly the plugins that resolve user contact details today (auth
    // strategies, catalog contacts, incident / maintenance notifications, and
    // notification itself, which resolves the recipient before every external
    // delivery, oncall, and problems, which resolves the name of a problem's
    // responder). Guarded by notification-backend's and problems-backend's
    // service-scope tests.
    serviceScope: [
      "auth-*",
      "catalog",
      "incident",
      "maintenance",
      "notification",
      "oncall",
      "problems",
    ],
  })
    .input(z.object({ userId: ResourceIdSchema.describe("User id, from auth.searchUsers.") }))
    .output(
      z
        .object({
          id: ResourceIdSchema,
          email: z.string(),
          name: z.string().nullable(),
        })
        .optional(),
    ),

  listUserIdentityFacts: proc({
    docs: {
      summary: "List users with their email trust and sign-in account ids (notification only)",
      description:
        "Used by personal notification channels to match people to an outside directory: only a VERIFIED, non-placeholder email or a sign-in account id is ever matched. Keyset-paginated by user id.",
    },
    operationType: "query",
    userType: "service",
    access: [],
    // `notification` resolves channel recipients; `backstage` reads the
    // Checkstack side of the directory/same-IdP identity mapping (plan v2,
    // decision 10). Both are pinned by a test (`auth-service-scope.test.ts`),
    // because a mocked RPC client bypasses this allowlist. `oncall` matches
    // external schedule people (GoAlert, ...) by VERIFIED email only.
    serviceScope: ["notification", "backstage", "oncall"],
  })
    .input(
      z.object({
        /** Include the account id of this sign-in provider (e.g. `ldap`). */
        providerId: z.string().min(1).max(100).optional(),
        /** Only these users (omit for everyone). */
        userIds: z.array(ResourceIdSchema).max(1000).optional(),
        /** Keyset cursor: return users with an id greater than this. */
        afterId: ResourceIdSchema.optional(),
        limit: z.number().int().min(1).max(1000).default(500),
      }),
    )
    .output(
      z.object({
        users: z.array(
          z.object({
            id: ResourceIdSchema,
            name: z.string(),
            email: z.string(),
            emailVerified: z.boolean(),
            emailIsPlaceholder: z.boolean(),
            /** Account id at `providerId`, when the user has one. */
            accountId: z.string().optional(),
          }),
        ),
        nextAfterId: ResourceIdSchema.optional(),
      }),
    ),

  filterUsersByAccessRule: proc({
    docs: {
      summary: "Filter a list of user ids to those holding an access rule, or access to one object (service only)",
      description: "Service-to-service helper, for example to narrow notification recipients to users who may see a resource.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userIds: z.array(ResourceIdSchema).max(1000),
        accessRule: ResourceIdSchema,
        /**
         * An object of the rule's resource type. With it the answer is who may
         * act on THAT object: team roles (inherited ones too) count, and a
         * private object is closed to people who only hold the rule globally.
         * Without it only the rule held through a role counts.
         */
        resourceId: ResourceIdSchema.optional(),
      }),
    )
    .output(z.array(z.string())),

  listUsersWithAccessRule: proc({
    docs: {
      summary: "List the users whose roles grant an access rule (service only)",
      description: "Service-to-service helper, for example to notify the holders of an admin rule about a platform problem without a follow. Team grants do not count; at most `limit` user ids.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        accessRule: ResourceIdSchema,
        limit: z.number().int().min(1).max(1000).default(500),
      }),
    )
    .output(z.array(z.string())),

  hasPeopleFromBeforeAccessModel: proc({
    docs: {
      summary: "Tell whether anybody used this instance before the 1.0 access model (service only)",
      description: "True when the oldest account is older than the conversion to the 1.0 access model, so the instance once ran a 0.x release. False for an instance that was installed on 1.0 or one of its candidates.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  }).output(z.boolean()),

  /**
   * Roles the 1.0 conversion replaced by another role (the uncustomized "users"
   * role became Viewer). Plugins that store role ids in their own tables (a
   * dashboard's visible roles) rewrite them with this; empty once nothing was
   * replaced.
   */
  getReplacedRoles: proc({
    docs: {
      summary: "List roles replaced by another role in the 1.0 access conversion (service only)",
      description: "Lets other plugins remap stored references from a retired role id to its replacement.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  }).output(
    z.array(z.object({ fromRoleId: ResourceIdSchema, toRoleId: ResourceIdSchema })),
  ),

  // ==========================================================================
  // APPLICATION MANAGEMENT (userType: "user" with access)
  // ==========================================================================

  getApplications: proc({
    ai: {
      label: "List applications",
      effect: "read",
      description:
        "List service-account applications with their roles, creator and last-used time. Secrets are never returned. Use this to find an application id.",
    },
    userType: "user",
    access: [authAccess.applications],
  }).output(
    z.array(
      z.object({
        id: ResourceIdSchema,
        name: z.string(),
        description: z.string().optional().nullable(),
        roles: z.array(z.string()),
        createdById: ResourceIdSchema,
        createdAt: z.coerce.date(),
        lastUsedAt: z.coerce.date().optional().nullable(),
      }),
    ),
  ),

  createApplication: proc({
    docs: {
      summary: "Create an application (API client) with a one-time secret",
      sideEffects: [
        "Creates the application with the default Applications role.",
      ],
      notes: [
        "The full secret is returned once and cannot be read again; use `regenerateApplicationSecret` to replace it.",
        "Refused when the default Applications role holds an access rule the caller does not hold.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create application",
      effect: "mutate",
      description:
        "Create an application (a service account with its own roles). The generated secret is redacted from the result; the operator reveals or regenerates it in the admin UI. Give the roles afterwards with {{tool:auth.updateApplication}}; find existing ones with {{tool:auth.getApplications}}.",
      projectResult: projectCreatedApplicationForModel,
    },
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.applications],
  })
    .input(
      z.object({
        name: z.string().min(1).max(100).describe("Application name."),
        description: z.string().max(500).optional().describe("What the application is for."),
      }),
    )
    .output(
      z.object({
        application: z.object({
          id: ResourceIdSchema,
          name: z.string(),
          description: z.string().optional().nullable(),
          roles: z.array(z.string()),
          createdById: ResourceIdSchema,
          createdAt: z.coerce.date(),
        }),
        secret: z.string(),
      }),
    ),

  updateApplication: proc({
    docs: {
      summary: "Rename an application or replace its roles",
      sideEffects: [
        "Updates the fields you send; when `roles` is sent, the application's role list is replaced.",
      ],
      notes: [
        "You may only modify an application whose authority you already hold, and only grant roles whose rules you hold.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No application has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update application",
      effect: "mutate",
      names: {
        id: { resource: "auth.applications", noun: "application" },
      },
      // The list replaces the current roles, so it can take access away.
      destructiveWhen: whenInput({
        schema: z.object({ roles: z.unknown().optional() }),
        is: ({ roles }) => roles !== undefined,
      }),
      description:
        "Change an application's name, description or roles. Find the id with {{tool:auth.getApplications}}; the roles list replaces the existing set.",
      preview: {
        summary: "Update the application {current.name}.",
        current: {
          procedure: "getApplications",
          args: {},
          match: { field: "id", input: "id" },
          notFound: "No application has this id.",
        },
        diff: { name: "name", description: "description", roles: "roles" },
      },
    },
    userType: "user",
    access: [authAccess.applications],
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Application id, from auth.getApplications."),
        name: z.string().min(1).max(100).optional().describe("New name."),
        description: z.string().max(500).optional().nullable().describe("New description; null clears it."),
        roles: z
          .array(z.string().min(1).max(200))
          .max(200)
          .optional()
          .describe("Complete set of role ids; replaces the current set."),
      }),
    )
    .output(z.void()),

  getApplicationUsage: proc({
    docs: {
      summary: "List what runs as an application",
      errors: [{ code: "NOT_FOUND", when: "No application has this id." }],
    },
    ai: {
      label: "List what uses an application",
      effect: "read",
      description:
        "List the automations and other objects that run as an API application (service account). Check this before {{tool:auth.deleteApplication}}.",
    },
    userType: "user",
    access: [authAccess.applications],
  })
    .route({ method: "GET" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the application, from auth.getApplications."),
      }),
    )
    .output(ApplicationUsageSchema),

  deleteApplication: proc({
    docs: {
      summary: "Delete an application and its role mappings",
      sideEffects: [
        "Deletes the application; its role mappings are removed by cascade and its secret stops working.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No application has this id." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Delete application",
      effect: "destructive",
      names: {
        id: { resource: "auth.applications", noun: "application" },
      },
      description:
        "Permanently delete an application; automations and clients using its secret stop working. Find the id with {{tool:auth.getApplications}}.",
    },
    userType: "user",
    access: [authAccess.applications],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the application to delete, from auth.getApplications."),
      }),
    )
    .output(z.void()),

  regenerateApplicationSecret: proc({
    docs: {
      summary: "Generate a new secret for an application and invalidate the old one",
      sideEffects: [
        "Replaces the stored secret hash; the previous secret stops working immediately.",
      ],
      notes: [
        "The new secret is returned once in plaintext and cannot be read again.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No application has this id." },
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Returns a freshly generated application secret in plain text, which would place credential material in the model transcript. Replace secrets in the admin UI.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.applications],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the application whose secret is regenerated."),
      }),
    )
    .output(z.object({ secret: z.string() })),

  /**
   * S2S: resolve a user's CURRENT roles, access rules, and team memberships
   * (the same enrichment a live session gets). Lets a plugin re-check what a
   * stored creator can see NOW, e.g. triage narrowing an anonymous wall link to
   * its creator's present view. Returns `null` when the user no longer exists.
   */
  enrichUserPrincipal: proc({
    docs: {
      summary: "Resolve a user's roles, access rules and team ids (service only)",
      description: "Service-to-service call that builds the full principal for a user id, used when a backend needs to authorize on behalf of that user.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ userId: ResourceIdSchema.describe("User id, from auth.searchUsers.") }))
    .output(
      z
        .object({
          id: ResourceIdSchema,
          name: z.string(),
          roles: z.array(z.string()),
          accessRules: z.array(z.string()),
          teamIds: z.array(ResourceIdSchema),
        })
        .nullable(),
    ),

  /**
   * S2S: resolve an application's CURRENT roles, access rules, and team
   * memberships. Used by the core auth service to build an `application`
   * principal from an app-principal token (automation `runAs` service
   * accounts) - resolved live on every call, never frozen into the token.
   * Returns `null` when the application no longer exists.
   */
  enrichApplicationPrincipal: proc({
    docs: {
      summary: "Resolve an application's roles, access rules and team ids (service only)",
      description: "Service-to-service call that builds the full principal for an application id.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ applicationId: ResourceIdSchema }))
    .output(
      z
        .object({
          id: ResourceIdSchema,
          name: z.string(),
          roles: z.array(z.string()),
          accessRules: z.array(z.string()),
          teamIds: z.array(ResourceIdSchema),
        })
        .nullable(),
    ),

  /**
   * List the applications the calling user may BIND as an automation's
   * service account. An application is bindable only when its resolved
   * access rules are a subset of the caller's (a user can never grant an
   * automation more authority than they hold); `*`-holders may bind any
   * application. Drives the "Run as" picker in the automation editor.
   */
  getBindableApplications: proc({
    ai: {
      label: "List bindable applications",
      effect: "read",
      description:
        "List the applications the caller may bind as an automation service account (those whose access rules and teams are a subset of the caller's). Set includeAccessRules to also return each application's effective rules.",
    },
    userType: "user",
    access: [],
  })
    .input(
      z
        .object({
          // Opt in to resolving and returning each app's effective access
          // rules. The UI picker leaves this off (it only needs id/name) so an
          // admin caller skips per-app rule resolution entirely; the AI propose
          // / service-account flow sets it to match a runAs against an action's
          // `requiredAccessRules`.
          includeAccessRules: z.boolean().optional(),
        })
        .optional(),
    )
    .output(
      z.array(
        z.object({
          id: ResourceIdSchema,
          name: z.string(),
          description: z.string().nullable().optional(),
          // The app's resolved effective access rules, present only when
          // `includeAccessRules` was requested. Safe to expose: every returned
          // app is bindable by the caller, so its rules are a subset of the
          // caller's own (or the caller is a `*` admin). Lets propose-time
          // validation check a chosen runAs without a separate lookup.
          accessRules: z.array(z.string()).optional(),
        }),
      ),
    ),

  // ==========================================================================
  // TEAM MANAGEMENT (userType: "authenticated" with access)
  // ==========================================================================

  getTeams: proc({
    ai: {
      label: "List teams",
      effect: "read",
      description:
        "List the teams the caller can see with member counts, how many systems each looks after and whether the caller manages each. Use this to find team ids.",
      core: true,
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a global `auth.teams.read` holder (or a service) sees every team; " +
        "everyone else sees only the teams they are a member or manager of.",
    },
  }).output(
    z.array(
      z.object({
        id: ResourceIdSchema,
        name: z.string(),
        description: z.string().optional().nullable(),
        memberCount: z.number(),
        isManager: z.boolean(),
        systemCount: z
          .number()
          .describe(
            "How many systems the team looks after (holds a role on).",
          ),
      }),
    ),
  ),

  getTeam: proc({
    ai: {
      label: "Get team",
      effect: "read",
      description:
        "Get one team with its members, managers and applications. Find the team id with {{tool:auth.getTeams}}.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "visible to a global `auth.teams.read` holder (or service), or a member " +
        "or manager of the team in `teamId`; otherwise resolves to not-found (no " +
        "existence leak).",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema.describe("Team id, from auth.getTeams.") }))
    .output(
      z
        .object({
          id: ResourceIdSchema,
          name: z.string(),
          description: z.string().optional().nullable(),
          members: z.array(
            z.object({ id: ResourceIdSchema, name: z.string(), email: z.string() }),
          ),
          managers: z.array(
            z.object({ id: ResourceIdSchema, name: z.string(), email: z.string() }),
          ),
          /** API applications in the team; they hold its roles like a member. */
          applications: z.array(
            z.object({ id: ResourceIdSchema, name: z.string() }),
          ),
        })
        .optional(),
    ),

  createTeam: proc({
    docs: {
      summary: "Create a team",
      sideEffects: [
        "Stores the team; add people with `addUserToTeam` and grant it resources with `writeRelation`.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create team",
      effect: "mutate",
      description:
        "Create a team with a name and optional description and return its id. Add members with {{tool:auth.addUserToTeam}}.",
    },
    userType: "authenticated",
    access: [authAccess.teams.manage],
  })
    .input(
      z.object({
        name: z.string().min(1).max(100).describe("Team name."),
        description: z.string().max(500).optional().describe("What the team is for."),
      }),
    )
    .output(z.object({ id: z.string() })),

  updateTeam: proc({
    docs: {
      summary: "Rename a team or change its description",
      notes: [
        "Needs the global team manage rule or being a manager of this team.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Update team",
      effect: "mutate",
      names: {
        id: { resource: "auth.teams", noun: "team" },
      },
      description:
        "Change a team's name or description. Find the team id with {{tool:auth.getTeams}}.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a service, a global `auth.teams.manage` holder, or a MANAGER of the team " +
        "in `id`. Enforced by `assertTeamManagementAccess`.",
    },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Team id, from auth.getTeams."),
        name: z.string().min(1).max(100).optional().describe("New team name."),
        description: z.string().max(500).optional().nullable().describe("New description; null clears it."),
      }),
    )
    .output(z.void()),

  deleteTeam: proc({
    docs: {
      summary: "Delete a team and every grant it holds",
      sideEffects: [
        "Deletes the team's members, managers, application memberships and all of its access grants and create capabilities in one transaction.",
      ],
      notes: [
        "Resources the team owned lose that owner relation.",
        "Needs the global team manage rule or being a manager of this team.",
        "Refused with CONFLICT while the team is the only one that can open a private resource; the error names them. Give another team access or end the privacy first.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete team",
      effect: "destructive",
      names: {
        id: { resource: "auth.teams", noun: "team" },
      },
      description:
        "Permanently delete a team, including its members, managers and resource grants. Find the team id with {{tool:auth.getTeams}}.",
    },
    userType: "authenticated",
    access: [authAccess.teams.manage],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the team to delete, from auth.getTeams."),
      }),
    )
    .output(z.void()),

  // Membership & manager mutations are gated at `teams.read` (NOT
  // `teams.manage`): the real authorization is the handler's
  // `assertTeamManagementAccess`, which allows a GLOBAL `teams.manage` holder OR
  // a manager of THIS specific team. Gating at `teams.manage` here would make
  // the middleware reject a team manager (who lacks the global rule) before the
  // handler runs, so a team manager could never manage their own team's
  // membership. Team CREATE/DELETE stay at `teams.manage` (admin-only).
  addUserToTeam: proc({
    docs: {
      summary: "Add a user to a team",
      sideEffects: [
        "Adds the membership; the user inherits the team's grants.",
      ],
      notes: [
        "Needs the global team manage rule or being a manager of this team.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Add user to team",
      effect: "mutate",
      description:
        "Add a user to a team as a member. Find the user id with {{tool:auth.searchUsers}} and the team id with {{tool:auth.getTeams}}.",
    },
    userType: "authenticated",
    interactiveOnly: true,
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a service, a global `auth.teams.manage` holder, or a MANAGER of the team " +
        "in `teamId`. Enforced by `assertTeamManagementAccess`.",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."), userId: ResourceIdSchema.describe("User id, from auth.searchUsers.") }))
    .output(z.void()),

  removeUserFromTeam: proc({
    docs: {
      summary: "Remove a user from a team",
      sideEffects: [
        "Removes the membership; the user loses the team's grants.",
      ],
      notes: [
        "Needs the global team manage rule or being a manager of this team.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove user from team",
      effect: "destructive",
      description:
        "Remove a user from a team, revoking the access the team grants them. Find members with {{tool:auth.getTeam}}.",
    },
    userType: "authenticated",
    interactiveOnly: true,
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a service, a global `auth.teams.manage` holder, or a MANAGER of the team " +
        "in `teamId`. Enforced by `assertTeamManagementAccess`.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."), userId: ResourceIdSchema.describe("User id, from auth.searchUsers.") }))
    .output(z.void()),

  addApplicationToTeam: proc({
    docs: {
      summary: "Add an application to a team",
      sideEffects: [
        "The application holds the team's roles from its next request on, on private resources too.",
        "Automations that run as the application get the same access.",
      ],
      notes: [
        "Also needs the global team manage rule or being a manager of this team.",
        "Refused when the application holds access rules, or is in a team, that the caller does not have.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Add application to team",
      effect: "mutate",
      description:
        "Add an API application (service account) to a team, so it can use what the team can, for example a CI key for one team's systems. Find the application id with {{tool:auth.getApplications}} and the team id with {{tool:auth.getTeams}}.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.applications],
    accessNote: {
      summary:
        "besides the rule, the caller must be a global `auth.teams.manage` holder " +
        "or a MANAGER of the team in `teamId`, and must hold every access rule and " +
        "team the application already has (a `*` administrator may add any).",
    },
  })
    .input(z.object({
      teamId: ResourceIdSchema.describe("Team id, from auth.getTeams."),
      applicationId: ResourceIdSchema.describe("Application id, from auth.getApplications."),
    }))
    .output(z.void()),

  removeApplicationFromTeam: proc({
    docs: {
      summary: "Remove an application from a team",
      sideEffects: [
        "The application, and automations that run as it, lose the team's access.",
      ],
      notes: [
        "Needs the global team manage rule or being a manager of this team.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove application from team",
      effect: "destructive",
      description:
        "Remove an API application (service account) from a team, revoking the access the team gives it. Find the applications of a team with {{tool:auth.getTeam}}.",
    },
    userType: "authenticated",
    interactiveOnly: true,
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a service, a global `auth.teams.manage` holder, or a MANAGER of the team " +
        "in `teamId`. Enforced by `assertTeamManagementAccess`.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({
      teamId: ResourceIdSchema.describe("Team id, from auth.getTeams."),
      applicationId: ResourceIdSchema.describe("Application id, from auth.getTeam."),
    }))
    .output(z.void()),

  addTeamManager: proc({
    docs: {
      summary: "Make a user a manager of a team",
      sideEffects: [
        "Adds the user as a team manager, who can then manage the team's membership.",
      ],
      notes: [
        "Needs the global team manage rule or being a manager of this team.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Add team manager",
      effect: "mutate",
      description:
        "Make a team member a manager of the team so they can administer it. Find ids with {{tool:auth.getTeam}}.",
    },
    userType: "authenticated",
    interactiveOnly: true,
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a service, a global `auth.teams.manage` holder, or a MANAGER of the team " +
        "in `teamId`. Enforced by `assertTeamManagementAccess`.",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."), userId: ResourceIdSchema.describe("User id, from auth.searchUsers.") }))
    .output(z.void()),

  removeTeamManager: proc({
    docs: {
      summary: "Remove a user as a manager of a team",
      sideEffects: [
        "Removes the manager role; the user stays a member if they were one.",
      ],
      notes: [
        "Needs the global team manage rule or being a manager of this team.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove team manager",
      effect: "destructive",
      description:
        "Remove a user's manager role on a team. Find managers with {{tool:auth.getTeam}}.",
    },
    userType: "authenticated",
    interactiveOnly: true,
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a service, a global `auth.teams.manage` holder, or a MANAGER of the team " +
        "in `teamId`. Enforced by `assertTeamManagementAccess`.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."), userId: ResourceIdSchema.describe("User id, from auth.searchUsers.") }))
    .output(z.void()),

  // --- Generic relation-tuple API (Target B) ---------------------------------
  // The access layer is one relation store. A team holds `viewer` (read),
  // `editor` (read+manage), or `owner` on an object `{objectType}:{objectId}`;
  // a `public` viewer marker (isPublic) means "the global RBAC path is open"
  // (its absence, with team grants, = private). `creator` is a type-level grant
  // (see setCreateGrant). The frontend maps read=viewer, manage=editor.

  // Who has access to an object + whether it is public (powers "Who can change
  // this"). Replaces getResourceTeamAccess + getResourceAccessSettings.
  listObjectRelations: proc({
    ai: {
      label: "List who can manage something",
      effect: "read",
      description:
        "List which teams hold viewer, editor or owner access on one resource and whether it is public. Resource types come from {{tool:auth.getResourceKinds}}; the object id comes from the owning plugin's list tool.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a global `auth.teams.read` holder sees every grant; otherwise the grant " +
        "list is returned only if you have a STAKE (a member/manager of a team " +
        "granted on the object), else an empty list - the public flag is always " +
        "returned.",
    },
  })
    .input(z.object({ objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."), objectId: ResourceIdSchema }))
    .output(
      z.object({
        teams: z.array(
          z.object({
            teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."),
            teamName: z.string(),
            relation: TeamRoleSchema,
          }),
        ),
        isPublic: z.boolean(),
      }),
    ),

  // Batched variant of listObjectRelations: owning team(s) + privacy for MANY
  // objects of one type in a single call, so a table can render an owner
  // indicator per row without an N+1. Every requested id gets an entry back.
  listObjectRelationsBulk: proc({
    ai: {
      label: "List who can manage several things",
      effect: "read",
      description:
        "Like {{tool:auth.listObjectRelations}} but for many resources of one type in a single call. Use this to show owners across a list.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "same STAKE rule as listObjectRelations, applied PER object: a global " +
        "`auth.teams.read` holder sees every grant; otherwise an object's grants " +
        "are hidden (empty) unless you are a member/manager of one of its granted " +
        "teams.",
    },
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectIds: z.array(ResourceIdSchema)
          .max(500)
          .describe("Ids of the resources."),
      }),
    )
    .output(
      z.object({
        objects: z.array(
          z.object({
            objectId: ResourceIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
            teams: z.array(
              z.object({
                teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."),
                teamName: z.string(),
                relation: TeamRoleSchema,
              }),
            ),
            isPublic: z.boolean(),
          }),
        ),
      }),
    ),

  // Set a team's access relation on an object (replaces its existing relation
  // there). Replaces setResourceTeamAccess.
  // Grant/downgrade a team's access on an object. Delegation authz declared on
  // the contract via the `objectRef` instance mode: `auth.teams.manage` is the
  // global admin OR-override; otherwise the middleware requires MANAGE on the
  // object named by `objectType`/`objectId` (the object's own `<type>.manage`
  // rule on a non-private object, or a team editor/owner grant on it). A
  // viewer-only team cannot reach this and so cannot elevate any team's access.
  writeRelation: proc({
    docs: {
      summary: "Grant a team viewer or editor access on one resource",
      sideEffects: [
        "Sets the team's relation on the resource, replacing any relation the team already had there.",
      ],
      notes: [
        "Find the resource type with `auth.getResourceKinds` and the team with `auth.getTeams`.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Grant a relation",
      effect: "mutate",
      names: {
        objectId: { resourceFrom: "objectType" },
      },
      // One team owns a resource, so a new owner takes that away from another.
      destructiveWhen: whenInput({
        schema: z.object({ relation: TeamRoleSchema }),
        is: ({ relation }) => relation === "owner",
      }),
      description:
        "Grant a team viewer or editor access on a resource, replacing any relation the team already has there. Teams come from {{tool:auth.getTeams}}; requires manage rights on the resource.",
    },
    userType: "authenticated",
    access: [authAccess.teams.manage],
    // Sharing a resource with other teams is the OWNER's act (an editor
    // changes the resource, an owner decides who else sees it).
    instanceAccess: { by: "object", typeParam: "objectType", idParam: "objectId", action: "share" },
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectId: ConcreteObjectIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
        teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."),
        relation: TeamRoleSchema.describe(
          "The team's role on the resource: viewer can read; responder can also operate (acknowledge, respond, run); editor can also change and delete; owner is an editor that may also share the resource with other teams (one owning team per resource: making a team the owner moves the previous owner to editor).",
        ),
      }),
    )
    .output(z.void()),

  // Remove all of a team's access relations on an object. Same per-object
  // delegation authz as writeRelation, declared via `objectRef`.
  removeRelation: proc({
    docs: {
      summary: "Remove a team's access to one resource",
      sideEffects: [
        "Deletes all of the team's relations on the resource.",
      ],
      notes: [
        "Refused with CONFLICT when the resource is private and no other team could open it any more. Give another team access or call auth.setObjectPublic first.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove a relation",
      effect: "destructive",
      names: {
        objectId: { resourceFrom: "objectType" },
      },
      description:
        "Remove all of a team's access relations on a resource, revoking the team's access to it. Inspect current grants with {{tool:auth.listObjectRelations}}; requires manage rights on the resource.",
    },
    userType: "authenticated",
    access: [authAccess.teams.manage],
    // Sharing a resource with other teams is the OWNER's act (an editor
    // changes the resource, an owner decides who else sees it).
    instanceAccess: { by: "object", typeParam: "objectType", idParam: "objectId", action: "share" },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectId: ConcreteObjectIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
        teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."),
      }),
    )
    .output(z.void()),

  // Toggle the public marker (privacy). Same per-object delegation authz as
  // writeRelation, declared via `objectRef`.
  setObjectPublic: proc({
    docs: {
      summary: "Mark a resource public or private",
      sideEffects: [
        "Sets the public marker, so everyone whose role allows it sees the resource, or only the teams that were given access.",
        "Clears the cached private-object list that the anonymous privacy filter uses.",
      ],
      notes: [
        "Changing who else sees a resource is the owner's act: you need the share level on it.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Change who can see something",
      effect: "mutate",
      names: {
        objectId: { resourceFrom: "objectType" },
      },
      // Private closes it to everyone outside the teams with access.
      destructiveWhen: whenInput({
        schema: z.object({ isPublic: z.boolean() }),
        is: ({ isPublic }) => !isPublic,
      }),
      description:
        "Mark a resource as public (everyone whose role allows it can see it) or private (only the teams that were given access can). Check the current state with {{tool:auth.listObjectRelations}}; requires manage rights on the resource.",
    },
    userType: "authenticated",
    access: [authAccess.teams.manage],
    // Sharing a resource with other teams is the OWNER's act (an editor
    // changes the resource, an owner decides who else sees it).
    instanceAccess: { by: "object", typeParam: "objectType", idParam: "objectId", action: "share" },
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectId: ConcreteObjectIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
        isPublic: z
          .boolean()
          .describe("true lets everyone whose role allows it see the resource; false limits it to the teams that were given access."),
      }),
    )
    .output(z.void()),

  // Whether the CALLER may edit this object's team access (add/remove teams,
  // toggle manage/privacy). Runs the SAME delegation authz as the write
  // procedures so the editor shows write controls exactly when a write would be
  // accepted - no frontend/backend drift. access: [] - handler computes it.
  canManageObjectAccess: proc({
    ai: {
      label: "Check who may change access",
      effect: "read",
      description:
        "Check whether the caller may change the team access of a resource, that is whether {{tool:auth.writeRelation}} would be accepted.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(z.object({ objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."), objectId: ResourceIdSchema }))
    .output(z.object({ allowed: z.boolean() })),

  // The teams the CALLER belongs to. No access rule: a caller may always read
  // their own memberships. Used by the create-form team-ownership picker.
  getMyTeams: proc({
    ai: {
      label: "List my teams",
      effect: "read",
      description:
        "List the teams the caller belongs to, and the teams the caller manages (a manager is not necessarily a member).",
    },
    userType: "authenticated",
    access: [],
  }).output(
    z.object({
      teams: z.array(z.object({ id: ResourceIdSchema, name: z.string() })),
      // Teams the caller MANAGES (can change members of). Read-only "Your teams"
      // on Profile shows the caller's role in each team from `teams` + this list.
      managedTeams: z.array(
        z.object({ id: ResourceIdSchema, name: z.string() }),
      ),
    }),
  ),

  // All object relations held by a team (the inverse of listObjectRelations).
  // Drives the per-team grant list on the Teams page. objectId is opaque; the
  // UI resolves names via resolveResourceNames.
  listSubjectRelations: proc({
    ai: {
      label: "List subject relations",
      effect: "read",
      description:
        "List every resource grant a team holds, with object type, id and relation. Find the team with {{tool:auth.getTeams}}; resolve grant names with {{tool:auth.resolveResourceNames}}.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a global `auth.teams.read` holder (or service), or a member/manager of " +
        "the team in `teamId`; otherwise forbidden.",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema.describe("Team id, from auth.getTeams.") }))
    .output(
      z.object({
        grants: z.array(
          z.object({
            objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
            objectId: ResourceIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
            relation: TeamRoleSchema,
          }),
        ),
      }),
    ),

  // What a team "also covers": counts of the things attached to the systems the
  // team has a role on (incidents, checks, SLOs, ...), per resource type. Same
  // visibility rule as listSubjectRelations. Drives the Teams page.
  getTeamCoverage: proc({
    ai: {
      label: "Get team coverage",
      effect: "read",
      description:
        "Count the things a team also covers through its systems: for each resource type that follows a system (incidents, maintenances, health checks, SLOs, streams, dashboards, status pages, dependencies) how many are attached to the systems the team holds a role on. Find the team with {{tool:auth.getTeams}}; list the systems themselves with {{tool:auth.listSubjectRelations}}.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a global `auth.teams.read` holder (or service), or a member/manager of " +
        "the team in `teamId`; otherwise forbidden.",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema.describe("Team id, from auth.getTeams.") }))
    .output(
      z.object({
        parentTypes: z
          .array(z.string().min(1).max(200))
          .describe(
            "Resource types the others follow (the platform's systems), from auth.getResourceKinds.",
          ),
        covers: z.array(
          z.object({
            resourceType: z
              .string()
              .min(1)
              .max(200)
              .describe("Resource type that follows a system, from auth.getResourceKinds."),
            count: z.number().int().min(1),
          }),
        ),
      }),
    ),

  // The team-scopable resource kinds known to the platform (derived from
  // registered contracts). Drives the teams admin UI for create-capability.
  getResourceKinds: proc({
    ai: {
      label: "List what teams can own",
      effect: "read",
      description:
        "List the resource types that can be granted to teams, with labels and whether teams can hold a create capability for them.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
  }).output(
    z.object({
      kinds: z.array(
        z.object({
          resourceType: ResourceIdSchema,
          label: z
            .string()
            .describe("Singular sentence-case name, e.g. \"Health check\"."),
          labelPlural: z
            .string()
            .describe("Plural of the label, e.g. \"Health checks\"."),
          pluginId: ResourceIdSchema,
          createCapable: z.boolean(),
        }),
      ),
    }),
  ),

  // The caller's own teams that hold MANAGE on ALL of the given resources.
  // Used by create forms to restrict the owning-team picker to teams that
  // actually manage the selected parent(s) — e.g. for an incident, the teams
  // that manage every selected system. Empty resourceIds => no teams.
  getMyManagingTeams: proc({
    ai: {
      label: "List teams I manage",
      effect: "read",
      description:
        "Given a resource type and ids, return the ids of the teams the caller manages that hold a grant on them.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(
      z.object({
        resourceType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        resourceIds: z.array(ResourceIdSchema)
          .max(500)
          .describe("Ids of the resources."),
      }),
    )
    .output(z.object({ teamIds: z.array(ResourceIdSchema) })),

  // --- Create-capability grants: which teams may CREATE a resource type ---
  // Distinct from membership: an admin grants a team the authority to create
  // resources of a type; members of that team may then create (and own) them
  // without the global manage rule. Absence => team-based create not allowed.

  // Grant/revoke a team's `creator` relation on a type-level object (its
  // authority to CREATE resources of a type). Replaces grantResourceCreate +
  // revokeResourceCreate with one toggle.
  setCreateGrant: proc({
    docs: {
      summary: "Allow or forbid a team from creating resources of a type",
      sideEffects: [
        "Sets or clears the team's type-level creator grant.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Set create grant",
      effect: "mutate",
      // Takes the right away again.
      destructiveWhen: whenInput({
        schema: z.object({ allowed: z.boolean() }),
        is: ({ allowed }) => !allowed,
      }),
      description:
        "Allow or forbid a team from creating resources of a type (the create capability). Types come from {{tool:auth.getResourceKinds}}; teams from {{tool:auth.getTeams}}.",
    },
    userType: "authenticated",
    access: [authAccess.teams.manage],
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."),
        allowed: z.boolean().describe("true grants the create capability, false revokes it."),
      }),
    )
    .output(z.void()),

  // The resource types a given team is allowed to create. Drives the per-team
  // create-capability UI. (maps to the team's `creator` tuples.)
  listTeamCreateGrants: proc({
    ai: {
      label: "List team create grants",
      effect: "read",
      description:
        "List the resource types a team may create. Find the team with {{tool:auth.getTeams}}.",
    },
    userType: "authenticated",
    access: [], // team-scoped: handler authorizes (member/manager) - see auth-backend router
    accessNote: {
      summary:
        "a global `auth.teams.read` holder (or service), or a member/manager of " +
        "the team in `teamId`; otherwise forbidden.",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema.describe("Team id, from auth.getTeams.") }))
    .output(z.object({ resourceTypes: z.array(z.string()) })),

  // Can the CURRENT caller create an object of `objectType` via a TEAM grant?
  // This is the frontend-facing mirror of the S2S `authorizeCreate` matrix,
  // minus the global-RBAC path (the frontend already checks the manage rule via
  // `useAccess`, and ORs it with this). It answers TRUE when the caller belongs
  // to a team that either:
  //   - holds a `creator` grant on `objectType` (per-type create capability), OR
  //   - holds a MANAGE grant on at least one object of `parentType` (the parent
  //     gate: e.g. "you manage a system, so you may open an incident for it").
  // `parentType` is supplied by the caller because auth is domain-agnostic — it
  // comes from the plugin's own `instanceAccess.create.parent.resourceType`.
  // Drives create-button/page visibility so team-scoped users see the actions
  // the backend would actually let them perform. Returns false for anonymous
  // callers and users with no teams.
  canCreate: proc({
    ai: {
      label: "Check create permission",
      effect: "read",
      description:
        "Check whether the caller may create resources of a type, optionally under a parent type.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        parentType: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe("Resource type of the parent the object is created under."),
        /**
         * The role the caller needs on `parentType`: the create rule's own level
         * (`operate` when responders may create, `manage` for configuration).
         * Defaults to `manage`, the pre-responder behavior.
         */
        parentAction: TeamActionSchema.optional().describe(
          "Role level needed on the parent type. Defaults to manage.",
        ),
        // Sibling self-service: also allow when the caller holds a `creator`
        // grant on any of these types (mirrors the backend
        // `instanceAccess.create.alsoAcceptCreatorOf`). Supplied by the caller
        // from the plugin's own contract so auth stays domain-agnostic.
        alsoAcceptCreatorOf: z
          .array(z.string().min(1).max(200))
          .max(50)
          .optional()
          .describe("Sibling resource types whose create capability also counts."),
      }),
    )
    .output(z.object({ allowed: z.boolean() })),

  // The set of resource types the CURRENT caller can create or manage ANY object
  // of via a TEAM grant (a `creator` grant, or an `editor`/`owner` grant on at
  // least one object of the type). Drives capability-aware NAV/ROUTE gating so a
  // team-scoped user who holds no global manage rule still sees the management
  // surfaces they can actually use. The frontend ORs the global RBAC rule on top.
  // Anonymous callers and users with no teams get an empty list.
  myManageableTypes: proc({
    ai: {
      label: "List my manageable types",
      effect: "read",
      description:
        "List the resource types the caller can manage through team grants.",
    },
    userType: "authenticated",
    access: [],
  }).output(z.object({ types: z.array(z.string()) })),

  // The resource types the CURRENT caller's teams hold grants on, at EVERY level
  // in one answer: the team half of the facts each `Gate` is evaluated against
  // (`GatePrincipal.teamGrants`). `read` / `operate` / `manage` count roles on
  // concrete objects (inherited types included); `create` is the type-wide
  // `creator` grant.
  myTeamGrantTypes: proc({
    ai: {
      label: "List my team grant types",
      effect: "read",
      description:
        "List the resource types the caller's teams hold grants on: the types they can read, operate and manage some object of, and the types they can create.",
    },
    userType: "authenticated",
    access: [],
  }).output(
    z.object({
      read: z.array(z.string()),
      operate: z.array(z.string()),
      manage: z.array(z.string()),
      create: z.array(z.string()),
    }),
  ),

  // The set of resource types the CURRENT caller holds a TEAM grant on, at a
  // chosen level. Sibling of `myManageableTypes` (whose shape is frozen in v1):
  // `action: "read"` counts viewer/editor/owner grants on concrete objects, so a
  // read-only team member is included; `objectGrantsOnly` drops the type-wide
  // `creator` grant, mirroring the server's bulk-by-parent post-filter (a parent
  // is kept only when a team grant covers that parent object). Drives the
  // `recordScoped` surface gate.
  myAccessibleTypes: proc({
    ai: {
      label: "List my accessible types",
      effect: "read",
      description:
        "List the resource types the caller holds team grants on, at read, operate or manage level. Includes types that follow a system (incidents, maintenances, ...) when the caller's team has the role on any system.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(
      z.object({
        /**
         * `manage` (default): types the caller can create or manage any object
         * of. `operate`: any responder-or-higher grant. `read`: types the caller
         * holds ANY team grant on (viewer, responder, editor or owner on a
         * concrete object), so read-only team members are counted. Types that
         * inherit through a system (incidents, ...) are included when the
         * caller holds a role satisfying the action on any system.
         */
        action: TeamActionSchema.optional(),
        /**
         * Count only grants on concrete objects (not the type-wide `creator`
         * grant).
         */
        objectGrantsOnly: z.boolean().optional(),
        /**
         * Also answer for each of these levels in ONE call (`byAction`), for a
         * caller that needs several levels at once (the tour's access
         * fingerprint) instead of one request per level.
         */
        actions: z.array(TeamActionSchema).max(3).optional(),
      }),
    )
    .output(
      z.object({
        types: z.array(z.string()),
        /** Present when `actions` was given: the types per requested level. */
        byAction: z.partialRecord(TeamActionSchema, z.array(z.string())).optional(),
      }),
    ),

  // Which of the given `resourceIds` (of `objectType`) may the CURRENT caller
  // act on at `action` level via a TEAM grant? The frontend-facing mirror of
  // the S2S `listAccessibleObjectIds`, resolved with `hasGlobalAccess: false` —
  // it returns ONLY the team-derived subset. The frontend ORs the global-RBAC
  // path (`useAccess(rule)`) on top, so a global-manage holder sees every row
  // and a team-scoped user sees exactly the rows their teams grant. This powers
  // per-row edit/delete gating so a user managing system X never sees a manage
  // action for system Y they cannot touch. Empty input or no teams => empty.
  listMyAccessibleResources: proc({
    ai: {
      label: "List what you can access",
      effect: "read",
      description:
        "Given a resource type, ids and an action (read, operate, manage or share), return which of those ids the caller can access through a team role, directly or inherited from the systems they are attached to.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        resourceIds: z.array(ResourceIdSchema)
          .max(500)
          .describe("Ids of the resources."),
        action: ObjectActionSchema.describe("Access level to check (share = may share it with other teams)."),
      }),
    )
    .output(z.object({ accessibleIds: z.array(ResourceIdSchema) })),

  // ==========================================================================
  // S2S ENDPOINTS FOR TEAM ACCESS (userType: "service")
  // ==========================================================================

  check: proc({
    docs: {
      summary: "Ask whether a principal holds a team grant on one object (service only)",
      description: "Core of per-resource (ReBAC) authorization: answers one user-or-application, object type, object id and action question.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userId: ResourceIdSchema,
        userType: z.enum(["user", "application"]),
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectId: ResourceIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
        action: ObjectActionSchema,
        hasGlobalAccess: z.boolean(),
      }),
    )
    .output(z.object({ hasAccess: z.boolean() })),

  listAccessibleObjectIds: proc({
    docs: {
      summary: "Filter object ids to those a principal can access (service only)",
      description: "Batch form of `check` used by list post-filters. `hasGlobalAccess` short-circuits to all ids.",
      notes: [
        "At most 500 ids per call.",
      ],
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userId: ResourceIdSchema,
        userType: z.enum(["user", "application"]),
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectIds: z.array(ResourceIdSchema)
          .max(500)
          .describe("Ids of the resources."),
        action: ObjectActionSchema,
        hasGlobalAccess: z.boolean(),
      }),
    )
    .output(z.array(z.string())),

  // The caller's READ SCOPE over one type, for a list endpoint that filters in
  // its own database (`instanceAccess: { by: "listFilter" }`). A caller with the
  // global rule gets `all` minus the team-private objects they hold no team grant
  // on; a caller without it gets exactly the ids their team grants reach (direct,
  // or inherited through a parent system). Omit `userId` for an anonymous caller.
  resolveReadScope: proc({
    docs: {
      summary: "Resolve a principal's read scope over an object type (service only)",
      description: "Backs the `listFilter` instance-access mode: returns either every object except some (`all` + `except`) or an explicit id list, which the owning plugin turns into a database filter before pagination. `hasGlobalAccess` is the caller's verdict on the type's global rule.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userId: ResourceIdSchema.optional(),
        userType: z.enum(["user", "application"]).optional(),
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        action: TeamActionSchema,
        hasGlobalAccess: z.boolean(),
      }),
    )
    .output(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("all"), except: z.array(z.string()) }),
        z.object({ kind: z.literal("ids"), ids: z.array(z.string()) }),
      ]),
    ),

  // Every object id of `objectType` on which one of `teamIds` holds one of
  // `relations` (type-level `*` creator rows are never returned). Backs
  // per-team scopes such as the triage "My teams" Home scope: the caller
  // passes the principal's team ids (already on the authenticated user).
  // One query on the `relation_tuple_by_subject` index.
  listObjectsForTeams: proc({
    docs: {
      summary: "List object ids of a type that given teams hold a relation on (service only)",
      description: "Backs per-team scopes such as the Home \"My teams\" view. Optionally includes children that inherit through a system.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        teamIds: z.array(ResourceIdSchema).max(500),
        relations: z.array(TeamRoleSchema).min(1).max(20),
        /**
         * Also return children of a type that inherits through a system (the
         * ids reachable through the teams' roles on their systems), resolved at
         * this action. Omitted: direct grants only (the pre-inheritance result).
         */
        inheritedAction: TeamActionSchema.optional(),
      }),
    )
    .output(z.object({ objectIds: z.array(ResourceIdSchema) })),

  // The OWNING team (relation `owner`) of each of `objectIds`, with the team's
  // display name. Objects without an owner are omitted. Backs owner labels on
  // cross-plugin surfaces (triage Home groups) without a per-object lookup.
  getObjectOwners: proc({
    docs: {
      summary: "Return the owning team of each given object (service only)",
      description: "Backs owner labels on cross-plugin lists. Objects without an owner are omitted, unless fallbackToEditors is set.",
      notes: [
        "At most 2000 ids per call.",
      ],
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectIds: z.array(ResourceIdSchema).max(2000),
        fallbackToEditors: z
          .boolean()
          .optional()
          .describe(
            "When true, an object without an owning team reports an editor team instead (tagged relation 'editor').",
          ),
      }),
    )
    .output(
      z.object({
        owners: z.array(
          z.object({
            objectId: ResourceIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
            teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."),
            teamName: z.string(),
            relation: z
              .enum(["owner", "editor"])
              .optional()
              .describe("'owner' for the owning team; 'editor' only for a fallback (see fallbackToEditors)."),
          }),
        ),
      }),
    ),

  // Every TEAM-PRIVATE object id of one type (objects carrying the privacy
  // marker). Backs the anonymous privacy filter (`AuthService.
  // filterPublicObjectIds`): an anonymous caller holds no team grants, so a
  // private object is never visible to it. Cached per type on the shared
  // platform cache and invalidated on every privacy change.
  listPrivateObjectIds: proc({
    docs: {
      summary: "List the team-private object ids of one type (service only)",
      description: "Backs the anonymous privacy filter: an anonymous caller holds no team grants, so private objects are never visible to it. Cached on the shared platform cache.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ objectType: ResourceIdSchema }))
    .output(z.array(z.string())),

  // Called BEFORE an object other things are attached to (a system) is deleted.
  keepChildrenPrivate: proc({
    docs: {
      summary: "Keep what is attached to an object private when it is deleted (service only)",
      description: "An attached object can be private, and reachable for its teams, only through its parent. Call this before deleting a parent object, while its links still exist, and do not delete it when this fails.",
      sideEffects: [
        "Marks every attached object that is private right now as private itself.",
        "Gives the parent's teams, directly, the role they reach on it through the parent. A role a team already holds is never lowered.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(z.object({ objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."), objectId: ResourceIdSchema }))
    .output(z.void()),

  // Delete every tuple for an object (called when a resource is deleted, to
  // clean up its grants). Replaces deleteResourceGrants.
  deleteObjectRelations: proc({
    docs: {
      summary: "Delete every access tuple of an object (service only)",
      description: "Called when a resource is deleted so its team grants are cleaned up.",
      sideEffects: [
        "Removes all relation tuples (owner, editor, viewer, public marker) for the object.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .route({ method: "DELETE" })
    .input(z.object({ objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."), objectId: ResourceIdSchema }))
    .output(z.void()),

  // Does the caller hold ANY team grant of the given level on a concrete object
  // of this TYPE? Lets the list/record post-filter tell a categorically
  // unauthorized caller (-> 403) from one legitimately scoped to empty (-> 200).
  hasAnyTypeGrant: proc({
    docs: {
      summary: "Ask whether a principal holds any team grant of a level on an object type (service only)",
      description: "Lets list and record post-filters tell a caller who has no access at all (403) from one legitimately scoped to an empty result (200).",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userId: ResourceIdSchema,
        userType: z.enum(["user", "application"]),
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        action: TeamActionSchema,
        /**
         * Also count a type-level `creator` grant (for the `type-scoped` gate, so
         * a team member who may create the type is authorized before owning any
         * instance). Optional; defaults to false to preserve the list/record
         * post-filter semantics.
         */
        includeCreator: z.boolean().optional(),
      }),
    )
    .output(z.object({ hasGrant: z.boolean() })),

  // Does the user manage at least one team? Lets the command palette and the
  // `findSettings` agent tool reveal Teams and access to a team manager with no
  // global rule, exactly as the settings UI does (`getMyAccessRules`).
  isTeamManager: proc({
    docs: {
      summary: "Ask whether a user manages at least one team (service only)",
      description: "Lets the settings search tools evaluate the same team-manager gate the settings UI uses.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ userId: ResourceIdSchema }))
    .output(z.object({ isTeamManager: z.boolean() })),

  // Is the user a manager of THIS team? Backs handler-enforced checks of other
  // plugins that let a team's managers configure something for the team (team
  // notification channels).
  isManagerOfTeam: proc({
    docs: {
      summary: "Ask whether a user manages or belongs to one team (service only)",
      description: "Backs handler-enforced checks in other plugins that let a team's managers configure something for their team, such as team notification channels, and its members see it.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userId: ResourceIdSchema,
        teamId: ResourceIdSchema.describe("Team id, from auth.getTeams."),
      }),
    )
    .output(
      z.object({
        isManager: z.boolean(),
        /** A member of the team (a manager counts as one). */
        isMember: z.boolean(),
        teamExists: z.boolean(),
        /** The team's name, when it exists (for messages naming the team). */
        teamName: z.string().optional(),
      }),
    ),

  // What may a TEAM (not a person) read? The team principal behind team
  // notification channels: its own grants (direct, or inherited through the
  // systems it holds a role on) plus objects a guest may read (the anonymous
  // role holds `readRule` and the object is not team-private). Teams hold no
  // global rules, so none apply. Fails closed for an unknown team.
  filterTeamReadable: proc({
    docs: {
      summary: "Filter object ids to those a team may read (service only)",
      description: "The team principal: ids the team holds a read-satisfying role on (directly or inherited through a system), plus public objects (the anonymous role holds `readRule` and the object is not team-private). Teams hold no global rules. Served from the shared cache, invalidated by grant and link changes.",
      notes: ["At most 500 ids per call.", "An unknown team reads nothing."],
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        teamId: ResourceIdSchema.describe("Team id, from auth.getTeams."),
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectIds: z.array(ResourceIdSchema).max(500).describe("Ids of the resources."),
        readRule: ResourceIdSchema.optional().describe(
          "Qualified read rule of the type. When the anonymous role holds it, objects that are not team-private count as readable (public).",
        ),
      }),
    )
    .output(z.object({ readableIds: z.array(z.string()) })),

  // Which teams have at least one CURRENT manager holding `accessRule`? A rule
  // leaf (anomaly, satellite) reaches a team only while a manager of the team
  // can see that kind of object ("a manager vouches"). Evaluated live, so a
  // manager losing the rule or leaving the team stops delivery.
  filterTeamsVouchedByManagers: proc({
    docs: {
      summary: "Filter teams to those with a manager holding an access rule (service only)",
      description: "Rule-gated notifications (anomalies, satellites) reach a team channel only while at least one current manager of the team holds the rule. Team grants do not count; the manager's roles do.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        teamIds: z.array(ResourceIdSchema).max(500),
        accessRule: ResourceIdSchema,
      }),
    )
    .output(z.object({ teamIds: z.array(z.string()) })),

  // Decide whether a caller may CREATE an object of `objectType`, and which team
  // (if any) should own it. Resolves the create-authorization matrix:
  //  - global manage + no team        -> { ownerTeamId: null }   (global object)
  //  - global manage + team T          -> { ownerTeamId: T }      (admin for team)
  //  - member, requested team T (in T, T has creator grant) -> { ownerTeamId: T }
  //  - member, no team, exactly 1 eligible team -> { ownerTeamId: that team }
  //  - member, no team, >1 eligible    -> BAD_REQUEST OWNER_TEAM_REQUIRED
  //  - otherwise                        -> FORBIDDEN
  authorizeCreate: proc({
    docs: {
      summary: "Decide whether a principal may create an object of a type and which team owns it (service only)",
      description: "Resolves the create-authorization matrix: global manage, team creator grant, or neither, and picks the owning team.",
      errors: [
        { code: "BAD_REQUEST", when: "The caller can create for several teams and did not name one (OWNER_TEAM_REQUIRED)." },
      ],
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userId: ResourceIdSchema,
        userType: z.enum(["user", "application"]),
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        requestedTeamId: ResourceIdSchema.optional(),
        hasGlobalManage: z.boolean(),
        // When the caller was already authorized to create by another gate
        // (e.g. manage on a parent object), skip the per-type creator
        // requirement and only resolve the owning team.
        alreadyAuthorized: z.boolean().optional(),
      }),
    )
    .output(
      z.object({
        ownerTeamId: ResourceIdSchema.nullable(),
        // Whether the new object should default to private. True when a team
        // member (without global manage) creates for their team; false for
        // admin/global creates (which stay globally readable).
        isPrivate: z.boolean(),
      }),
    ),

  // Does the caller hold a type-level `creator` capability on `objectType` for
  // any of their teams? Strictly the `creator` grant - an instance editor/owner
  // grant does NOT count. Backs the `create.alsoAcceptCreatorOf` sibling gate so
  // a caller who may create type A is authorized to create type B.
  hasCreateCapability: proc({
    docs: {
      summary: "Ask whether a principal holds a type-level creator grant on an object type (service only)",
      description: "Strictly the `creator` grant; an instance editor or owner grant does not count. Backs the sibling-create gate.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userId: ResourceIdSchema,
        userType: z.enum(["user", "application"]),
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
      }),
    )
    .output(z.object({ hasCapability: z.boolean() })),

  // Record ownership of a freshly-created object: the team gets the `owner`
  // relation and, unless isPrivate, the `public` viewer marker. Called by create
  // handlers after the object row is persisted.
  setOwner: proc({
    docs: {
      summary: "Record the owning team of a freshly created object (service only)",
      description: "Called by create handlers after persisting the object.",
      sideEffects: [
        "Writes the `owner` relation for the team and, unless private, the `public` viewer marker.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        objectType: z
          .string()
          .min(1)
          .max(200)
          .describe("Resource type, from auth.getResourceKinds."),
        objectId: ResourceIdSchema
          .describe("Id of the resource, from the owning plugin's list tool."),
        teamId: ResourceIdSchema
          .describe("Team id, from auth.getTeams."),
        isPrivate: z.boolean().optional(),
      }),
    )
    .output(z.void()),

  getOwnStrategyConfig: proc({
    docs: {
      summary: "Read the calling auth strategy's own configuration (service only)",
      description: "Lets a strategy plugin load its saved settings and check whether the admin enabled it; a strategy must refuse to mint sessions when disabled.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z
        .object({
          strategyId: ResourceIdSchema.optional().describe(
            "Which of the calling plugin's strategies; required only when the plugin registered more than one.",
          ),
        })
        .optional(),
    )
    .output(
    z.object({
      config: z.record(z.string(), z.unknown()),
      /**
       * Whether the calling strategy is enabled (the admin's Authentication
       * Settings toggle). A strategy MUST refuse to mint sessions when false.
       * Check it before reading `config`: a method nobody has set up yet
       * answers `enabled: false` with an empty `config`.
       */
      enabled: z.boolean(),
    }),
  ),

  /**
   * Per-subject login throttle for auth strategies that verify credentials
   * themselves (e.g. LDAP). Read-only: reports whether the subject (e.g. a
   * username) is currently locked out by too many recent FAILED attempts. The
   * counter is shared (Postgres), so the cap holds across every pod.
   */
  checkLoginThrottle: proc({
    docs: {
      summary: "Check whether a login subject is locked out (auth strategies only)",
      description: "Read-only throttle check for strategies that verify credentials themselves (for example LDAP). The counter is shared in Postgres so the cap holds across pods.",
    },
    operationType: "query",
    userType: "service",
    access: [],
    serviceScope: ["auth-*"],
  })
    .input(z.object({ subject: z.string().min(1).max(512) }))
    .output(z.object({ allowed: z.boolean() })),

  /** Record one FAILED login attempt for a subject (see `checkLoginThrottle`). */
  recordLoginFailure: proc({
    docs: {
      summary: "Record one failed login attempt for a subject (auth strategies only)",
      sideEffects: [
        "Increments the shared failed-attempt counter for the subject and may start a lockout.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    serviceScope: ["auth-*"],
  })
    .input(z.object({ subject: z.string().min(1).max(512) }))
    .output(z.object({ allowed: z.boolean() })),

  /**
   * Take one login attempt for a subject BEFORE checking the password, in one
   * step with the decision, so parallel attempts cannot pass the cap together
   * (`checkLoginThrottle` followed by `recordLoginFailure` can). Call
   * `releaseLoginAttempt` for every outcome other than a wrong password.
   */
  reserveLoginAttempt: proc({
    docs: {
      summary: "Take one login attempt for a subject before checking the password (auth strategies only)",
      description: "Counts the attempt and decides in one step, shared by every pod. Give the attempt back with `releaseLoginAttempt` unless the password was wrong.",
      sideEffects: [
        "Increments the shared attempt counter for the subject, unless the subject is already at the limit.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    serviceScope: ["auth-*"],
  })
    .input(z.object({ subject: z.string().min(1).max(512) }))
    .output(z.object({ allowed: z.boolean() })),

  /** Give back an attempt taken with `reserveLoginAttempt` that was not a wrong password. */
  releaseLoginAttempt: proc({
    docs: {
      summary: "Give back a login attempt that did not fail on a wrong password (auth strategies only)",
      sideEffects: [
        "Decrements the shared attempt counter for the subject, never below zero.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    serviceScope: ["auth-*"],
  })
    .input(z.object({ subject: z.string().min(1).max(512) }))
    .output(z.void()),

  /**
   * Atomically mark a one-time identifier (e.g. a SAML assertion fingerprint)
   * as consumed until `expiresAt`. Returns `firstUse: false` when the same id
   * was already consumed and has not expired yet - i.e. a replay. Backed by a
   * shared Postgres table, so a replay is detected across every pod. Ids are
   * namespaced per calling plugin.
   */
  consumeOneTimeId: proc({
    docs: {
      summary: "Atomically mark a one-time id (such as a SAML assertion) as used (auth strategies only)",
      description: "Returns `firstUse: false` on a replay. Backed by a shared table so a replay is caught on every pod; ids are namespaced per calling plugin.",
      sideEffects: [
        "Stores the id until `expiresAt`.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
    serviceScope: ["auth-*"],
  })
    .input(
      z.object({
        id: ResourceIdSchema,
        expiresAt: z.coerce.date(),
      }),
    )
    .output(z.object({ firstUse: z.boolean() })),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(AuthApi);
export const AuthApi = createClientDefinition({ plugin: pluginMetadata, contract: authContract });

/**
 * The caller's own access facts: what the frontend gate evaluator
 * (`core.access`) reads to decide every other read. They are the ONLY
 * procedures read with the ungated `useAccessFactQuery` (a gate cannot gate
 * the facts it is computed from); `scripts/gated-query-usage.test.ts` fails on
 * any other ungated read.
 */
export const ACCESS_FACT_PROCEDURES = [
  "getMyAccessRules",
  "myTeamGrantTypes",
  "myAccessibleTypes",
  "canCreate",
  "listMyAccessibleResources",
] as const satisfies readonly (keyof typeof authContract)[];
