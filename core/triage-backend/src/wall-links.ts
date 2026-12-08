import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { AuthUser, SafeDatabase } from "@checkstack/backend-api";
import {
  MAX_ACTIVE_WALL_LINKS,
  WALL_LINK_RATE_LIMIT_PER_MINUTE,
  WALL_LINK_TOKEN_PREFIX,
  type GetWallLinkSnapshotOutput,
  type WallLink,
  type WallLinkScope,
  type WallSnapshot,
  type WallLinkStatus,
  type WallLinkView,
} from "@checkstack/triage-common";
import * as schema from "./schema";

/**
 * Wall links (04 K3): anonymous, read-only kiosk URLs for Home.
 *
 * Authorization is handler-enforced (no declarative mode can express it), so
 * every decision is a PURE function here, pinned by `wall-links.test.ts`:
 * - {@link authorizeWallLinkScope}: who may freeze which scope (create).
 * - {@link decideWallLinkRead}: which token reads, and when (anonymous read).
 * The contract's `accessNote`s state exactly these rules.
 */

const DAY_MS = 86_400_000;
/** UUID length (8-4-4-4-12 with dashes). */
const LINK_ID_LENGTH = 36;
/** Fixed rate-limit window. */
export const WALL_LINK_RATE_WINDOW_MS = 60_000;

/** Markers other auth branches set on a principal (see auth-backend). */
const NON_INTERACTIVE_MARKERS = ["personalAccessTokenId", "viaOAuthToken"];

/** Hex SHA-256 of a link secret (the secret is 256 random bits). */
export function hashWallLinkSecret({ secret }: { secret: string }): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/** Generate a new link. The full `token` is shown to the creator once. */
export function generateWallLinkToken(): {
  id: string;
  token: string;
  prefix: string;
  tokenHash: string;
} {
  const id = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  return {
    id,
    token: `${WALL_LINK_TOKEN_PREFIX}${id}_${secret}`,
    prefix: `${WALL_LINK_TOKEN_PREFIX}${id.slice(0, 8)}`,
    tokenHash: hashWallLinkSecret({ secret }),
  };
}

/** PURE: split `ckwall_<id>_<secret>`; undefined for anything malformed. */
export function parseWallLinkToken({
  token,
}: {
  token: string;
}): { id: string; secret: string } | undefined {
  if (!token.startsWith(WALL_LINK_TOKEN_PREFIX)) return undefined;
  const rest = token.slice(WALL_LINK_TOKEN_PREFIX.length);
  if (rest.charAt(LINK_ID_LENGTH) !== "_") return undefined;
  const id = rest.slice(0, LINK_ID_LENGTH);
  const secret = rest.slice(LINK_ID_LENGTH + 1);
  if (!/^[0-9a-f-]{36}$/i.test(id) || secret.length === 0) return undefined;
  return { id, secret };
}

/** PURE: lifecycle status at `now`. */
export function wallLinkStatus({
  expiresAt,
  revokedAt,
  now,
}: {
  expiresAt: Date | null;
  revokedAt: Date | null;
  now: Date;
}): WallLinkStatus {
  if (revokedAt) return "revoked";
  if (expiresAt && expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

/** PURE: constant-time compare of two hex hashes. */
function hashesEqual({ a, b }: { a: string; b: string }): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * PURE: may this token read at `now`? A missing row, a wrong secret, a revoked
 * and an expired link all answer `unavailable` (indistinguishable on purpose:
 * no probing which links exist).
 */
export function decideWallLinkRead({
  row,
  secret,
  now,
}: {
  row: { tokenHash: string; expiresAt: Date | null; revokedAt: Date | null } | undefined;
  secret: string;
  now: Date;
}): { ok: true } | { ok: false; reason: "unavailable" } {
  if (!row) return { ok: false, reason: "unavailable" };
  if (!hashesEqual({ a: hashWallLinkSecret({ secret }), b: row.tokenHash })) {
    return { ok: false, reason: "unavailable" };
  }
  if (wallLinkStatus({ ...row, now }) !== "active") {
    return { ok: false, reason: "unavailable" };
  }
  return { ok: true };
}

/** PURE: the fixed window a read at `now` counts against. */
export function rateWindowStart({ now }: { now: Date }): Date {
  return new Date(
    Math.floor(now.getTime() / WALL_LINK_RATE_WINDOW_MS) * WALL_LINK_RATE_WINDOW_MS,
  );
}

/** PURE: verdict for a post-increment window count. */
export function rateVerdict({
  count,
  windowStart,
  now,
  limit = WALL_LINK_RATE_LIMIT_PER_MINUTE,
}: {
  count: number;
  windowStart: Date;
  now: Date;
  limit?: number;
}): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  if (count <= limit) return { allowed: true };
  const resetMs = windowStart.getTime() + WALL_LINK_RATE_WINDOW_MS - now.getTime();
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil(resetMs / 1000)),
  };
}

/**
 * PURE: may `principal` freeze `scope` into an anonymous link? The link reads
 * with trusted access, so its scope may never exceed the creator's own view:
 * - only an interactive user session (not an application, a personal access
 *   token or an OAuth/MCP token) may mint the credential;
 * - every system must be readable by the creator (`readableSystemIds`, from
 *   the catalog directory: a global read rule or a team grant);
 * - every team must be one of the creator's own teams.
 * Every problem is reported at once.
 */
export function authorizeWallLinkScope({
  principal,
  scope,
  readableSystemIds,
}: {
  principal: AuthUser;
  scope: WallLinkScope;
  /** `null` when the directory cannot tell (then no system scope is allowed). */
  readableSystemIds: ReadonlySet<string> | null;
}): { ok: true } | { ok: false; problems: string[] } {
  if (principal.type !== "user") {
    return {
      ok: false,
      problems: ["Only a signed-in user can create a wall link."],
    };
  }
  if (NON_INTERACTIVE_MARKERS.some((marker) => principal[marker] !== undefined)) {
    return {
      ok: false,
      problems: [
        "A wall link cannot be created with an API or OAuth token; create it in the app.",
      ],
    };
  }
  const problems: string[] = [];
  if (scope.kind === "systems") {
    const denied = scope.systemIds.filter(
      (id) => !readableSystemIds || !readableSystemIds.has(id),
    );
    if (denied.length > 0) {
      problems.push(
        `You cannot see ${denied.length === 1 ? "this system" : "these systems"}, so a link cannot show ${denied.length === 1 ? "it" : "them"}: ${denied.join(", ")}`,
      );
    }
  } else {
    const mine = new Set(principal.teamIds);
    const denied = scope.teamIds.filter((id) => !mine.has(id));
    if (denied.length > 0) {
      problems.push(
        `You are not a member of ${denied.length === 1 ? "this team" : "these teams"}: ${denied.join(", ")}`,
      );
    }
  }
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}

type WallLinkRow = typeof schema.triageWallLinks.$inferSelect;

/** PURE: a row as listed (never the hash). */
export function toWallLinkDto({
  row,
  now,
}: {
  row: WallLinkRow;
  now: Date;
}): WallLink {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    view: row.view as WallLinkView,
    scope: row.scope,
    environmentId: row.environmentId,
    createdByName: row.createdByName,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
    status: wallLinkStatus({ ...row, now }),
  };
}

export class WallLinkLimitError extends Error {}

/** Postgres-backed link store (shared DB: every pod answers the same). */
export interface WallLinkStore {
  create(args: {
    name: string;
    view: WallLinkView;
    scope: WallLinkScope;
    environmentId: string | null;
    expiresInDays?: number;
    createdByUserId: string;
    createdByName: string;
  }): Promise<{ token: string; wallLink: WallLink }>;
  list(): Promise<WallLink[]>;
  revoke(args: { id: string }): Promise<boolean>;
  revokeForUser(args: { userId: string }): Promise<void>;
  findById(args: { id: string }): Promise<WallLinkRow | undefined>;
  /**
   * Count one read against the link's current window and record `lastUsedAt`
   * in ONE atomic UPDATE (correct across pods). Returns the post-increment
   * count, or undefined when the link was revoked meanwhile.
   */
  countRead(args: {
    id: string;
    now: Date;
  }): Promise<{ count: number; windowStart: Date } | undefined>;
}

export function createWallLinkStore({
  db,
  now = () => new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  now?: () => Date;
}): WallLinkStore {
  const t = schema.triageWallLinks;

  return {
    async create({
      name,
      view,
      scope,
      environmentId,
      expiresInDays,
      createdByUserId,
      createdByName,
    }) {
      const at = now();
      const [{ active } = { active: 0 }] = await db
        .select({ active: sql<number>`count(*)::int` })
        .from(t)
        .where(
          and(isNull(t.revokedAt), or(isNull(t.expiresAt), gt(t.expiresAt, at))),
        );
      if (Number(active) >= MAX_ACTIVE_WALL_LINKS) {
        throw new WallLinkLimitError(
          `At most ${MAX_ACTIVE_WALL_LINKS} wall links can be active. Revoke one first.`,
        );
      }
      const generated = generateWallLinkToken();
      const [row] = await db
        .insert(t)
        .values({
          id: generated.id,
          name,
          prefix: generated.prefix,
          tokenHash: generated.tokenHash,
          view,
          scope,
          environmentId,
          createdByUserId,
          createdByName,
          createdAt: at,
          expiresAt:
            expiresInDays === undefined
              ? null
              : new Date(at.getTime() + expiresInDays * DAY_MS),
        })
        .returning();
      return { token: generated.token, wallLink: toWallLinkDto({ row, now: at }) };
    },

    async list() {
      const at = now();
      const rows = await db.select().from(t).orderBy(desc(t.createdAt));
      return rows.map((row) => toWallLinkDto({ row, now: at }));
    },

    async revoke({ id }) {
      const rows = await db
        .update(t)
        .set({ revokedAt: now() })
        .where(and(eq(t.id, id), isNull(t.revokedAt)))
        .returning({ id: t.id });
      return rows.length > 0;
    },

    async revokeForUser({ userId }) {
      await db
        .update(t)
        .set({ revokedAt: now() })
        .where(and(eq(t.createdByUserId, userId), isNull(t.revokedAt)));
    },

    async findById({ id }) {
      const [row] = await db.select().from(t).where(eq(t.id, id)).limit(1);
      return row;
    },

    async countRead({ id, now: at }) {
      const windowStart = rateWindowStart({ now: at });
      const rows = await db
        .update(t)
        .set({
          // Right-hand sides see the OLD row: same window -> +1, else restart.
          rateWindowCount: sql`case when ${t.rateWindowStart} = ${windowStart.toISOString()}::timestamptz then ${t.rateWindowCount} + 1 else 1 end`,
          rateWindowStart: windowStart,
          lastUsedAt: at,
        })
        .where(and(eq(t.id, id), isNull(t.revokedAt)))
        .returning({ count: t.rateWindowCount });
      const count = rows[0]?.count;
      return count === undefined ? undefined : { count, windowStart };
    },
  };
}

/**
 * The anonymous read, end to end (the handler is a thin shell around it):
 * parse -> look up by id -> verify secret and lifecycle -> count the read on
 * the shared row (rate limit + lastUsedAt) -> read the FROZEN scope through
 * the trusted reader. Unknown, wrong, revoked and expired tokens all answer
 * `unavailable`; nothing is written for them.
 */
export async function readWallLinkSnapshot({
  token,
  store,
  readWall,
  now,
}: {
  token: string;
  store: Pick<WallLinkStore, "findById" | "countRead">;
  readWall: (args: {
    title: string;
    scope: WallLinkScope;
    environmentId: string | null;
  }) => Promise<WallSnapshot>;
  now: Date;
}): Promise<GetWallLinkSnapshotOutput> {
  const parsed = parseWallLinkToken({ token });
  const row = parsed ? await store.findById({ id: parsed.id }) : undefined;
  const decision = decideWallLinkRead({ row, secret: parsed?.secret ?? "", now });
  if (!decision.ok || !row) return { state: "unavailable" };
  const counted = await store.countRead({ id: row.id, now });
  if (!counted) return { state: "unavailable" };
  const rate = rateVerdict({ ...counted, now });
  if (!rate.allowed) {
    return { state: "rate_limited", retryAfterSeconds: rate.retryAfterSeconds };
  }
  const snapshot = await readWall({
    title: row.name,
    scope: row.scope,
    environmentId: row.environmentId,
  });
  return { state: "ok", snapshot };
}
