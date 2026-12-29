import { z } from "zod";
import { proc, ResourceIdSchema, pluginIconSchema } from "@checkstack/common";
import { notificationAccess } from "./access";

/**
 * Personal channel identities: the proven address a channel (Backstage, ...)
 * reaches a person at. See `NotificationStrategy.personal` in backend-api.
 */

/** Where an active identity came from. */
export const IdentitySourceSchema = z.enum([
  /** The person signed in to the outside system. */
  "login",
  /** The person typed a code the outside system delivered to the address. */
  "code",
  /** An admin's field mapping on a sign-in account id vouches for it. */
  "vouched",
  /** Saved in the channel's settings before identities existed. */
  "legacy",
  /** The old release's guess, confirmed by the directory at upgrade. */
  "legacy-guess",
]);
export type IdentitySource = z.infer<typeof IdentitySourceSchema>;

/**
 * - `none`: no address yet.
 * - `active`: proven; alerts are delivered.
 * - `suggested`: the directory found a likely match; the person decides.
 * - `paused`: was active, but the directory no longer confirms it.
 */
export const IdentityStatusSchema = z.enum([
  "none",
  "active",
  "suggested",
  "paused",
]);

export const MyChannelIdentitySchema = z.object({
  strategyId: ResourceIdSchema,
  displayName: z.string(),
  icon: pluginIconSchema.optional(),
  status: IdentityStatusSchema,
  /** The address as people read it (e.g. `user:default/jane.doe`). */
  address: z.string().optional(),
  source: IdentitySourceSchema.optional(),
  /** Why the identity is paused, in plain words. */
  reason: z.string().optional(),
  /** When the address was proven. */
  verifiedAt: z.coerce.date().optional(),
  suggestion: z
    .object({
      address: z.string(),
      displayName: z.string().optional(),
      /** An admin mapping vouches for it: turning it on needs no code. */
      vouched: z.boolean(),
    })
    .optional(),
  /** "Later" was chosen; the prompt is hidden until then. */
  snoozedUntil: z.coerce.date().optional(),
  /** "Sign in with <channel>" is available (an admin test passed). */
  canSignIn: z.boolean(),
  /** Manual entry is possible (a directory or the channel can verify it). */
  inputHint: z.string().optional(),
  /** The person's account email is verified (used for suggestions by email). */
  emailVerified: z.boolean(),
  /** The email is a directory placeholder (e.g. name@ldap.local). */
  emailIsPlaceholder: z.boolean(),
});
export type MyChannelIdentity = z.infer<typeof MyChannelIdentitySchema>;

export const StartIdentityCodeResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("sent"),
    challengeId: ResourceIdSchema,
    /** The address the code went to. */
    sentTo: z.string(),
    expiresAt: z.coerce.date(),
  }),
  z.object({ status: z.literal("rate-limited"), retryAfterMs: z.number() }),
  /** The address does not exist in the outside system. */
  z.object({ status: z.literal("not-found"), message: z.string() }),
  z.object({ status: z.literal("invalid-input"), message: z.string() }),
  /** Another Checkstack user already uses this address. */
  z.object({ status: z.literal("taken"), message: z.string() }),
  /** The outside system could not be reached or refused the message. */
  z.object({ status: z.literal("send-failed"), message: z.string() }),
]);
export type StartIdentityCodeResult = z.infer<typeof StartIdentityCodeResultSchema>;

export const ConfirmIdentityCodeResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("connected"), address: z.string() }),
  z.object({ status: z.literal("wrong-code"), attemptsLeft: z.number() }),
  z.object({
    status: z.enum(["expired", "locked", "not-found", "other-user", "taken"]),
  }),
]);
export type ConfirmIdentityCodeResult = z.infer<typeof ConfirmIdentityCodeResultSchema>;

/** Admin: how suggestions are found. */
export const IdentityDiscoverySchema = z.object({
  /**
   * - `off`: no suggestions, instance-wide. People sign in or type their address.
   * - `email`: a person's VERIFIED email is matched to `directoryField`.
   * - `account`: a sign-in account id (e.g. the LDAP uid) is matched to
   *   `directoryField`.
   */
  mode: z.enum(["off", "email", "account"]),
  /** The directory field to match on (one of the channel's fields, or a custom path). */
  directoryField: z.string().min(1).max(300).optional(),
  /** Sign-in provider whose account id is matched (`account` mode), e.g. `ldap`. */
  providerId: z.string().min(1).max(100).optional(),
  /**
   * `account` mode only: the admin vouches for the mapping, so people turn a
   * suggestion on without a code.
   */
  vouch: z.boolean().default(false),
});
export type IdentityDiscovery = z.infer<typeof IdentityDiscoverySchema>;
/** A discovery update: an omitted `vouch` is kept while the rule stays the same. */
export type IdentityDiscoveryUpdate = Omit<IdentityDiscovery, "vouch"> & {
  vouch?: boolean;
};

export const IdentityLoginStatusSchema = z.object({
  /**
   * - `untested`: no Test sign-in passed with the current client settings.
   * - `available`: Test sign-in passed; people see "Sign in with ...".
   * - `unavailable`: the last Test sign-in failed (`reason`).
   * - `not-configured`: the channel has no sign-in client settings.
   */
  status: z.enum(["untested", "available", "unavailable", "not-configured"]),
  reason: z.string().optional(),
  checkedAt: z.coerce.date().optional(),
  /** Discovery probe on save: does the server offer an OAuth server? */
  probe: z.enum(["unknown", "oauth-server", "no-oauth-server", "unreachable"]),
  /** The redirect URI to register with the outside system. */
  redirectUri: z.string(),
});

export const IdentityCoverageSchema = z.object({
  active: z.number(),
  suggested: z.number(),
  paused: z.number(),
  /** Users the last directory sync could not match. */
  notFound: z.number(),
  conflicts: z.array(
    z.object({
      address: z.string(),
      users: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
  lastSync: z
    .object({
      at: z.coerce.date(),
      ok: z.boolean(),
      error: z.string().optional(),
    })
    .optional(),
});

export const ChannelIdentityAdminSchema = z.object({
  strategyId: ResourceIdSchema,
  displayName: z.string(),
  discovery: IdentityDiscoverySchema,
  /** Fields the directory offers to match on (path and label). */
  directoryFields: z.array(z.object({ path: z.string(), label: z.string() })),
  /** The field matched to a verified email by default. */
  emailField: z.string().optional(),
  customField: z
    .object({
      prefix: z.string(),
      label: z.string(),
      placeholder: z.string().optional(),
    })
    .optional(),
  hasDirectory: z.boolean(),
  hasLogin: z.boolean(),
  login: IdentityLoginStatusSchema,
  coverage: IdentityCoverageSchema,
});
export type ChannelIdentityAdmin = z.infer<typeof ChannelIdentityAdminSchema>;

const StrategyIdInput = ResourceIdSchema.describe(
  "Delivery strategy id of a channel that reaches people by a personal address (e.g. Backstage), from notification.getUserDeliveryChannels.",
);

/** The personal-identity procedures, spread into `notificationContract`. */
export const identityProcedures = {
  getMyChannelIdentities: proc({
    ai: {
      label: "Get my channel identities",
      effect: "read",
      description:
        "List the current user's addresses on channels that reach people by a personal address (for example their Backstage user): whether each is connected, waiting for them to confirm a suggestion, or paused, and how it was proven.",
    },
    userType: "user",
    access: [],
  }).output(z.array(MyChannelIdentitySchema)),

  startChannelIdentityCode: proc({
    docs: {
      summary: "Send a confirmation code to an address on an outside channel",
      sideEffects: [
        "Delivers a 6-digit code through the channel to the address (the suggestion, or what the caller typed).",
      ],
      notes: [
        "The address must exist in the channel's directory and must not be used by another person.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Proving which outside account belongs to the person is an identity decision they must make themselves in the browser, by reading the code delivered to that account.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(
      z.object({
        strategyId: StrategyIdInput,
        /** What the person typed; omit to confirm the current suggestion. */
        input: z.string().min(1).max(500).optional(),
      }),
    )
    .output(StartIdentityCodeResultSchema),

  confirmChannelIdentityCode: proc({
    docs: {
      summary: "Confirm an outside address with the code it received",
      sideEffects: ["Connects the address; alerts start going there."],
    },
    ai: {
      exclude:
        "Only the person who read the code in their outside account may confirm it; an agent must never confirm a code it was handed.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(
      z.object({
        strategyId: StrategyIdInput,
        challengeId: ResourceIdSchema,
        code: z.string().min(6).max(20),
      }),
    )
    .output(ConfirmIdentityCodeResultSchema),

  respondToChannelIdentitySuggestion: proc({
    docs: {
      summary: "Answer a suggested outside address: turn it on, not me, or later",
      notes: [
        "`turn-on` works without a code only when an admin mapping vouches for the suggestion; otherwise confirm with a code.",
      ],
    },
    ai: {
      exclude:
        "Whether a suggested outside account is really the person's is their own decision in the browser.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(
      z.object({
        strategyId: StrategyIdInput,
        response: z.enum(["turn-on", "not-me", "later"]),
      }),
    )
    .output(
      z.object({
        status: z.enum(["connected", "dismissed", "snoozed", "needs-code", "no-suggestion"]),
      }),
    ),

  startChannelIdentitySignIn: proc({
    docs: {
      summary: "Start signing in to an outside system to connect its address",
      description:
        "Returns the authorization URL of the outside system (OpenID Connect with PKCE). The browser returns to Checkstack, which verifies the ID token and connects the address.",
      idempotent: false,
    },
    ai: {
      exclude:
        "Returns a sign-in URL the person must open in their browser; an agent cannot complete it.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(
      z.object({
        strategyId: StrategyIdInput,
        returnUrl: z.string().max(2000).optional(),
      }),
    )
    .output(z.object({ authUrl: z.string() })),

  disconnectChannelIdentity: proc({
    ai: {
      label: "Disconnect channel identity",
      effect: "destructive",
      description:
        "Disconnect the current user's address on a personal channel (for example their Backstage user); alerts stop going there until they connect it again. Find channels with {{tool:notification.getMyChannelIdentities}}.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(z.object({ strategyId: StrategyIdInput }))
    .output(z.void()),

  getChannelIdentityAdmin: proc({
    ai: {
      label: "Get channel identity overview",
      effect: "read",
      description:
        "For a channel that reaches people by a personal address (for example Backstage): how suggestions are found (by verified email, by a sign-in account id, or off), whether Sign in is available, and coverage (connected, waiting to confirm, paused, not found, conflicts). Find channel ids with {{tool:notification.getDeliveryStrategies}}.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(z.object({ strategyId: StrategyIdInput }))
    .output(ChannelIdentityAdminSchema),

  updateChannelIdentitySettings: proc({
    ai: {
      label: "Update channel identity settings",
      effect: "mutate",
      description:
        "Change how a personal channel finds people: `off` turns suggestions off instance-wide; `email` matches a person's verified email to a directory field; `account` matches a sign-in account id (providerId, e.g. ldap) to a directory field and may vouch for the mapping so people connect without a code. Read the current settings and the available fields first with {{tool:notification.getChannelIdentityAdmin}}.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(
      z.object({
        strategyId: StrategyIdInput,
        // The matching rule is ONE choice, replaced as a whole. `vouch` waives
        // the confirmation code, so it is only ever kept for the SAME rule.
        discovery: IdentityDiscoverySchema.extend({
          vouch: IdentityDiscoverySchema.shape.vouch
            .unwrap()
            .optional()
            .describe(
              "account mode only: people turn a suggestion on without a code. Omitted, it stays as it is while mode, providerId and directoryField stay the same, and is off for a changed rule.",
            ),
        }),
      }),
    )
    .output(z.void()),

  startChannelIdentitySignInTest: proc({
    docs: {
      summary: "Run the mandatory Test sign-in for a channel's sign-in client",
      description:
        "Returns the authorization URL for one real sign-in round trip. Sign in with the channel becomes available to people only after it passes.",
      idempotent: false,
    },
    ai: {
      exclude:
        "A test sign-in needs the admin's browser and outside account; an agent cannot complete it.",
    },
    operationType: "mutation",
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(
      z.object({
        strategyId: StrategyIdInput,
        returnUrl: z.string().max(2000).optional(),
      }),
    )
    .output(z.object({ authUrl: z.string() })),

  syncChannelDirectory: proc({
    ai: {
      label: "Sync channel directory",
      effect: "mutate",
      description:
        "Re-read a personal channel's directory now: refreshes suggestions, pauses addresses that no longer match, and updates coverage. It runs in the background; read the result with {{tool:notification.getChannelIdentityAdmin}}.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(z.object({ strategyId: StrategyIdInput }))
    .output(z.object({ queued: z.boolean() })),

  inviteToChannel: proc({
    ai: {
      label: "Invite to channel",
      effect: "mutate",
      description:
        "Invite everyone who has not connected a personal channel (for example Backstage) yet: each gets one in-app message that names their suggested address, if any, and links to their channel settings. Nothing is sent outside Checkstack.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(z.object({ strategyId: StrategyIdInput }))
    .output(z.object({ invited: z.number() })),

  /**
   * Every active identity of a channel (service only): another plugin (for
   * example Backstage) resolves an address to a Checkstack user with it.
   */
  listChannelIdentities: proc({
    docs: {
      summary: "List a personal channel's active identities (service only)",
      description:
        "Backend-to-backend call returning every ACTIVE identity of a channel as a `{ userId, address }` pair, so another plugin can resolve an address (for example a Backstage user ref) to a Checkstack user.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ strategyId: StrategyIdInput }))
    .output(
      z.object({
        identities: z.array(z.object({ userId: z.string(), address: z.unknown() })),
      }),
    ),

  /**
   * Vouch a channel identity for a user (service only). Stores an active
   * `vouched` row (an admin-mapped link, never proof by the person); refused
   * when the address already belongs to another user.
   */
  vouchChannelIdentity: proc({
    docs: {
      summary: "Vouch a channel identity for a user (service only)",
      description:
        "Backend-to-backend call that stores an admin-confirmed (`vouched`) identity for a channel: the same personal-identity store a proven sign-in uses, so notifications start working with no second step. Refused when the address is already another user's active identity.",
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        strategyId: StrategyIdInput,
        userId: z.string().min(1).max(255),
        address: z.unknown(),
        matchedBy: z.string().max(500).optional(),
      }),
    )
    .output(z.object({ ok: z.boolean(), reason: z.string().nullable() })),
};
