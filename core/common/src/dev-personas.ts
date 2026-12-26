import { z } from "zod";
import type { AccessRule } from "./access-utils";
import { NO_TEAM_GRANTS, teamGrantTypes, type GatePrincipal } from "./gate";

/**
 * Dev personas: the identities `checkstack-dev --as <persona>` can run as.
 *
 * Only the DATA lives here (names, ids, cookie), so the dev server (CLI + Vite
 * shell), the backend dev auth and the auth plugin's dev seed agree on one
 * definition. The personas are evaluated through the real authorization path:
 * `editor` and `viewer` are real users with real role and team rows, and
 * `guest` is the real anonymous caller. Nothing here grants access by itself.
 */
export const DEV_PERSONAS = ["admin", "editor", "viewer", "guest"] as const;

export const devPersonaSchema = z.enum(DEV_PERSONAS);
export type DevPersona = z.infer<typeof devPersonaSchema>;

/** The persona used when none is chosen: the all-powerful dev admin. */
export const DEFAULT_DEV_PERSONA: DevPersona = "admin";

/** Cookie the dev shell sets to switch persona without a restart. */
export const DEV_PERSONA_COOKIE = "checkstack_dev_persona";

/** The backend child process reads the default persona from this env var. */
export const DEV_PERSONA_ENV = "CHECKSTACK_DEV_PERSONA";

/** The signed-in identity of a persona (`guest` has none). */
export interface DevPersonaIdentity {
  id: string;
  name: string;
  email: string;
}

/** The synthetic all-powerful dev user (stable across releases). */
export const DEV_ADMIN_IDENTITY: DevPersonaIdentity = {
  id: "dev-user",
  name: "Dev User",
  email: "dev@checkstack.local",
};

/**
 * Real seeded users of the non-admin personas. Their rows (user, role, team
 * membership, team grants) are written idempotently by the auth plugin when
 * the dev auth flag is on.
 */
export const DEV_PERSONA_USERS = {
  editor: {
    id: "dev-editor",
    name: "Dev Editor",
    email: "editor@checkstack.local",
  },
  viewer: {
    id: "dev-viewer",
    name: "Dev Viewer",
    email: "viewer@checkstack.local",
  },
} as const satisfies Record<"editor" | "viewer", DevPersonaIdentity>;

/** The team the `editor` persona belongs to (it holds the create grants). */
export const DEV_PERSONA_TEAM = {
  id: "dev-team",
  name: "Dev team",
  description: "Seeded by checkstack-dev for the editor persona.",
} as const;

/** What each persona is, in one line (CLI help, docs and the shell switcher). */
export const DEV_PERSONA_DESCRIPTIONS: Record<DevPersona, string> = {
  admin: "every access rule (the default)",
  editor:
    "viewer role plus a team grant to create and edit, no global manage rule",
  viewer: "read-only global rules, no team",
  guest: "anonymous, signed out",
};

/** The identity a persona is signed in as, or `undefined` for `guest`. */
export function identityOfPersona({
  persona,
}: {
  persona: DevPersona;
}): DevPersonaIdentity | undefined {
  if (persona === "admin") return DEV_ADMIN_IDENTITY;
  if (persona === "guest") return undefined;
  return DEV_PERSONA_USERS[persona];
}

/**
 * The persona a request asks for through the switcher cookie, falling back to
 * `fallback` when the cookie is absent or names an unknown persona (a value is
 * never trusted before it is validated).
 */
export function personaFromCookieHeader({
  cookieHeader,
  fallback,
}: {
  cookieHeader: string | null | undefined;
  fallback: DevPersona;
}): DevPersona {
  if (!cookieHeader) return fallback;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== DEV_PERSONA_COOKIE) continue;
    const parsed = devPersonaSchema.safeParse(part.slice(separator + 1).trim());
    return parsed.success ? parsed.data : fallback;
  }
  return fallback;
}

/** The rows that make the seeded personas real users of the auth plugin. */
export interface DevPersonaSeed {
  users: DevPersonaIdentity[];
  /** `user_role` rows. Both seeded personas hold the built-in viewer role. */
  userRoles: Array<{ userId: string; roleId: string }>;
  teams: Array<{ id: string; name: string; description: string }>;
  userTeams: Array<{ userId: string; teamId: string }>;
  /** `relation_tuple` rows: a type-level `creator` grant per team-scoped type. */
  tuples: Array<{
    objectType: string;
    objectId: string;
    relation: "creator";
    subjectType: "team";
    subjectId: string;
  }>;
}

/**
 * Build the seed rows. The editor's team gets a `creator` grant on EVERY
 * create-capable resource type loaded in the instance (the plugin under
 * development and the core plugins it co-loads), which is exactly what the
 * Teams UI writes for "this team may create X". Pure and deterministic, so
 * re-seeding is idempotent.
 */
export function buildDevPersonaSeed({
  createCapableTypes,
  viewerRoleId,
}: {
  createCapableTypes: readonly string[];
  viewerRoleId: string;
}): DevPersonaSeed {
  const { editor, viewer } = DEV_PERSONA_USERS;
  return {
    users: [editor, viewer],
    userRoles: [
      { userId: editor.id, roleId: viewerRoleId },
      { userId: viewer.id, roleId: viewerRoleId },
    ],
    teams: [{ ...DEV_PERSONA_TEAM }],
    userTeams: [{ userId: editor.id, teamId: DEV_PERSONA_TEAM.id }],
    tuples: [...new Set(createCapableTypes)].toSorted().map((objectType) => ({
      objectType,
      objectId: "*",
      relation: "creator" as const,
      subjectType: "team" as const,
      subjectId: DEV_PERSONA_TEAM.id,
    })),
  };
}

/** Id of the built-in Viewer role every seeded persona holds (`auth-common`). */
const SEEDED_VIEWER_ROLE_ID = "viewer";

/**
 * The caller facts (`GatePrincipal`) a persona is evaluated against, derived
 * from the SAME seed the dev server writes (`buildDevPersonaSeed`), so a gate
 * test and `checkstack-dev --as <persona>` cannot disagree about who a persona
 * is:
 *
 * - `admin`: signed in, the `*` wildcard, no team.
 * - `editor`: signed in, the Viewer role (every `read` rule), a member (not a
 *   manager) of the seeded team, which holds a `creator` grant on every
 *   `createCapableTypes` entry (those types are the editor's
 *   `teamGrants.create`).
 * - `viewer`: signed in, the Viewer role, no team.
 * - `guest`: not signed in; holds only the rules the Anonymous role grants
 *   (the `isPublic` ones).
 *
 * The Viewer role of an instance is the cumulative `view` capability preset;
 * with the default capabilities of `defineResource` that is every `read` rule.
 * A plugin that declares its own capabilities passes `viewerRules` to say
 * exactly which rules its Viewer preset holds.
 */
export function devPersonaPrincipal({
  persona,
  rules,
  createCapableTypes,
  viewerRules,
  guestRules,
}: {
  persona: DevPersona;
  /** Every access rule the surface under test knows (the rule universe). */
  rules: readonly AccessRule[];
  /** Resource types the editor's team may create (`creator` grants). */
  createCapableTypes: readonly string[];
  /** Override the Viewer preset (qualified rule ids). Default: every `read` rule. */
  viewerRules?: readonly string[];
  /** Override the Anonymous role (qualified rule ids). Default: every `isPublic` rule. */
  guestRules?: readonly string[];
}): GatePrincipal {
  const identity = identityOfPersona({ persona });
  if (!identity) {
    return {
      isAuthenticated: false,
      accessRules: guestRules ?? [
        ...new Set(
          rules.filter((rule) => rule.isPublic).map((rule) => rule.qualifiedId),
        ),
      ],
      isInAnyTeam: false,
      managesAnyTeam: false,
      teamGrants: NO_TEAM_GRANTS,
    };
  }
  if (persona === "admin") {
    return {
      isAuthenticated: true,
      accessRules: ["*"],
      isInAnyTeam: false,
      managesAnyTeam: false,
      teamGrants: NO_TEAM_GRANTS,
    };
  }
  const seed = buildDevPersonaSeed({
    createCapableTypes,
    viewerRoleId: SEEDED_VIEWER_ROLE_ID,
  });
  const holdsViewer = seed.userRoles.some(
    (row) => row.userId === identity.id && row.roleId === SEEDED_VIEWER_ROLE_ID,
  );
  const teamIds = new Set(
    seed.userTeams
      .filter((row) => row.userId === identity.id)
      .map((row) => row.teamId),
  );
  return {
    isAuthenticated: true,
    accessRules: holdsViewer
      ? (viewerRules ?? [
          ...new Set(
            rules
              .filter((rule) => rule.level === "read")
              .map((rule) => rule.qualifiedId),
          ),
        ])
      : [],
    isInAnyTeam: teamIds.size > 0,
    managesAnyTeam: false,
    teamGrants: teamGrantTypes({
      create: seed.tuples
        .filter((tuple) => teamIds.has(tuple.subjectId))
        .map((tuple) => tuple.objectType),
    }),
  };
}
