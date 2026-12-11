import { z } from "zod";
import { ResourceIdSchema, statusKindSchema } from "@checkstack/common";
import { TriageScopeSchema } from "./schemas";

// ─── Wall screen (04 K2) ─────────────────────────────────────────────────────

/** Heartbeat buckets per tile. */
export const WALL_HEARTBEAT_BUCKETS = 36;
/** Window the tiles' heartbeat covers (6 hours, 10-minute buckets). */
export const WALL_WINDOW_MS = 6 * 3_600_000;
/** Most tiles one wall shows (the bulk heartbeat's limit). */
export const MAX_WALL_TILES = 200;

/**
 * One system tile. This is the PUBLIC-SAFE allow-list the anonymous wall link
 * emits too (pattern: the status-page widget DTOs): a name, a status and
 * plain facts about it. No issue titles, owners, people, links or internal ids.
 */
export const WallTileSchema = z.object({
  /** Opaque, stable within one snapshot. The system id on a signed-in wall only. */
  key: z.string(),
  name: z.string(),
  /** Worst current status; `up` when the system has no issue. */
  status: statusKindSchema,
  /** When the current problem started (ISO), when known. */
  since: z.string().nullable(),
  /** Number of current issues on the system. */
  issueCount: z.number().int().min(0),
  /**
   * Reference of the most severe open incident on the system (`INC-208`), when
   * there is one. A bare number, no title: it is the one incident fact the
   * public wall may show.
   */
  incidentReference: z.string().nullable(),
  /** Name of the upstream system this one is down through, if that is its only problem. */
  viaName: z.string().nullable(),
  /** Next maintenance start within a day (ISO), when known. */
  nextMaintenanceAt: z.string().nullable(),
  /** Exactly `window.buckets` statuses, oldest first; `null` = no data. */
  heartbeat: z.array(statusKindSchema.nullable()),
});
export type WallTile = z.infer<typeof WallTileSchema>;

export const WallKpisSchema = z.object({
  down: z.number().int(),
  degraded: z.number().int(),
  maintenance: z.number().int(),
  up: z.number().int(),
  nodata: z.number().int(),
});
export type WallKpis = z.infer<typeof WallKpisSchema>;

export const WallSnapshotSchema = z.object({
  /** Header label: the scope ("My teams") or the wall link's name. */
  title: z.string(),
  generatedAt: z.string(),
  window: z.object({
    from: z.string(),
    to: z.string(),
    buckets: z.number().int(),
  }),
  kpis: WallKpisSchema,
  /** Worst first. */
  tiles: z.array(WallTileSchema),
  /** More systems were in scope than {@link MAX_WALL_TILES}. */
  truncated: z.boolean(),
  /** Some issue sources could not be read: the wall may look better than it is. */
  incomplete: z.boolean(),
});
export type WallSnapshot = z.infer<typeof WallSnapshotSchema>;

/**
 * The signed-in wall (`triage.getWall`): the snapshot plus each tile's status
 * keyed by system id, so the contract can strip systems the caller cannot
 * read. Never part of a wall-link snapshot, which must not reveal system ids.
 */
export const SignedInWallSnapshotSchema = WallSnapshotSchema.extend({
  systemStatuses: z.record(z.string(), statusKindSchema),
});
export type SignedInWallSnapshot = z.infer<typeof SignedInWallSnapshotSchema>;

export const GetWallInputSchema = z.object({
  scope: TriageScopeSchema.optional(),
  environmentId: z.string().max(200).nullish(),
});
export type GetWallInput = z.infer<typeof GetWallInputSchema>;

// ─── Wall links (04 K3) ──────────────────────────────────────────────────────

/**
 * Wall links: a revocable, read-only kiosk URL for Home that works without
 * signing in. Token format `ckwall_<linkId>_<secret>`; only a SHA-256 hash of
 * the secret is stored and the URL is shown once. The token travels in the URL
 * fragment (`#`), so it never reaches server logs or a Referer header.
 */
export const WALL_LINK_TOKEN_PREFIX = "ckwall_";
/** Most active links one instance may hold. */
export const MAX_ACTIVE_WALL_LINKS = 100;
/** Most systems or teams one link may freeze. */
export const MAX_WALL_LINK_SCOPE_IDS = MAX_WALL_TILES;
/** Longest optional lifetime. */
export const MAX_WALL_LINK_DAYS = 365;
/** Reads one link may make per minute (a wall polls every 30 s). */
export const WALL_LINK_RATE_LIMIT_PER_MINUTE = 30;
/**
 * `unavailable` answers one client address may cause per minute on the public
 * endpoint (unknown, wrong, revoked and expired tokens alike), counted across
 * every server. Past it the address gets `rate_limited` instead.
 */
export const WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE = 20;
/** Systems the wall-link picker returns per page. */
export const WALL_LINK_SYSTEM_PAGE_SIZE = 25;

/**
 * What a link shows: Home's wall, or one dashboard. The `dashboard` view is
 * supplied by the dashboards plugin through the triage wall-view extension
 * point; triage itself stays ignorant of dashboards.
 */
export const WallLinkViewSchema = z.enum(["home", "dashboard"]);
export type WallLinkView = z.infer<typeof WallLinkViewSchema>;

/**
 * The frozen scope: these systems, the systems of these teams, or (view
 * `dashboard`) one dashboard. A dashboard link reads that dashboard's layout
 * and widget snapshots as its creator, narrowed at every read.
 */
export const WallLinkScopeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("dashboard"),
    dashboardId: ResourceIdSchema,
  }),
  z.object({
    kind: z.literal("systems"),
    systemIds: z
      .array(z.string().min(1).max(200))
      .min(1)
      .max(MAX_WALL_LINK_SCOPE_IDS),
  }),
  z.object({
    kind: z.literal("teams"),
    teamIds: z
      .array(z.string().min(1).max(200))
      .min(1)
      .max(MAX_WALL_LINK_SCOPE_IDS),
  }),
]);
export type WallLinkScope = z.infer<typeof WallLinkScopeSchema>;
/** The scopes a Home wall link may freeze (the dashboard scope has no systems). */
export type HomeWallLinkScope = Exclude<WallLinkScope, { kind: "dashboard" }>;

export const WallLinkStatusSchema = z.enum(["active", "expired", "revoked"]);
export type WallLinkStatus = z.infer<typeof WallLinkStatusSchema>;

/** A link as listed: metadata only, never the secret or its hash. */
export const WallLinkSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Display prefix (`ckwall_` + the first characters of the id). */
  prefix: z.string(),
  view: WallLinkViewSchema,
  scope: WallLinkScopeSchema,
  environmentId: z.string().nullable(),
  createdByName: z.string(),
  createdAt: z.date(),
  expiresAt: z.date().nullable(),
  lastUsedAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
  status: WallLinkStatusSchema,
});
export type WallLink = z.infer<typeof WallLinkSchema>;

/**
 * PURE: the problems of a view / scope pairing (a `dashboard` view takes a
 * dashboard scope and no environment; a `home` view takes systems or teams).
 * Empty when consistent. Shared by the contract refinement and the UI.
 */
export function wallLinkViewProblems({
  view,
  scope,
  environmentId,
}: {
  view: WallLinkView;
  scope: WallLinkScope;
  environmentId?: string | null;
}): string[] {
  if (view === "dashboard") {
    const problems: string[] = [];
    if (scope.kind !== "dashboard") {
      problems.push(
        'A dashboard wall link needs a dashboard scope: { kind: "dashboard", dashboardId }.',
      );
    }
    if (environmentId) {
      problems.push(
        "A dashboard wall link takes no environment: the dashboard's own queries pick theirs.",
      );
    }
    return problems;
  }
  return scope.kind === "dashboard"
    ? ["A Home wall link needs a systems or teams scope."]
    : [];
}

export const CreateWallLinkInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("Name of the wall link, shown in the manager list."),
    view: WallLinkViewSchema.default("home"),
    scope: WallLinkScopeSchema,
    environmentId: z.string().max(200).nullish(),
    /** Omit for a link that lasts until it is revoked. */
    expiresInDays: z.number().int().min(1).max(MAX_WALL_LINK_DAYS).optional(),
  })
  .superRefine((input, ctx) => {
    for (const message of wallLinkViewProblems(input)) {
      ctx.addIssue({ code: "custom", path: ["scope"], message });
    }
  });

export const CreateWallLinkOutputSchema = z.object({
  /** The token for the URL fragment. Shown once; it cannot be retrieved again. */
  token: z.string(),
  wallLink: WallLinkSchema,
});

export const RevokeWallLinkInputSchema = z.object({
  id: ResourceIdSchema,
});
export const RevokeWallLinkOutputSchema = z.object({ revoked: z.boolean() });

export const GetWallLinkSnapshotInputSchema = z.object({
  token: z.string().min(1).max(200),
});

/**
 * A non-Home view a link resolved to (today: a dashboard). `payload` is the
 * contributing plugin's own public-safe document; the frontend slot that
 * renders `view` validates it against that plugin's schema.
 */
export const WallViewPayloadSchema = z.object({
  view: WallLinkViewSchema,
  title: z.string(),
  generatedAt: z.string(),
  payload: z.record(z.string(), z.unknown()),
});
export type WallViewPayload = z.infer<typeof WallViewPayloadSchema>;

/** The anonymous read: the snapshot, or why there is none. */
export const GetWallLinkSnapshotOutputSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("ok"), snapshot: WallSnapshotSchema }),
  /** A link to a non-Home view (a dashboard). */
  z.object({ state: z.literal("view"), view: WallViewPayloadSchema }),
  /** Unknown, revoked or expired: indistinguishable on purpose. */
  z.object({ state: z.literal("unavailable") }),
  z.object({
    state: z.literal("rate_limited"),
    retryAfterSeconds: z.number().int(),
  }),
]);
export type GetWallLinkSnapshotOutput = z.infer<
  typeof GetWallLinkSnapshotOutputSchema
>;

/** One system the wall-link picker offers. */
export const WallLinkSystemOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
});

/** Search and page through the systems the caller may put on a wall link. */
export const SearchWallLinkSystemsInputSchema = z.object({
  /** Case-insensitive part of the system name. */
  query: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe("Case-insensitive part of the system name."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(WALL_LINK_SYSTEM_PAGE_SIZE)
    .describe("Systems per page."),
  offset: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .default(0)
    .describe("How many matching systems to skip."),
});

export const SearchWallLinkSystemsOutputSchema = z.object({
  systems: z.array(WallLinkSystemOptionSchema),
  /** Systems matching the query, over all pages. */
  total: z.number().int(),
  hasMore: z.boolean(),
});
export type SearchWallLinkSystemsOutput = z.infer<
  typeof SearchWallLinkSystemsOutputSchema
>;
