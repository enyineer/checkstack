import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { AuthUser, SafeDatabase } from "@checkstack/backend-api";
import type { TriageWallViewRead } from "@checkstack/triage-backend-api";
import {
  MAX_ACTIVE_WALL_LINKS,
  WALL_LINK_RATE_LIMIT_PER_MINUTE,
  WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE,
  WALL_LINK_TOKEN_PREFIX,
  type GetWallLinkSnapshotOutput,
  isHomeWallLinkScope,
  type HomeWallLinkScope,
  type SearchWallLinkSystemsOutput,
  WALL_LINK_HOME_VIEW,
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
  view,
  scope,
  readableSystemIds,
}: {
  principal: AuthUser;
  view: WallLinkView;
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
  if (principal.credential) {
    return {
      ok: false,
      problems: [
        "A wall link cannot be created with an API or OAuth token; create it in the app.",
      ],
    };
  }
  // A contributed view's target is judged by the view's own provider (it owns
  // the target's visibility rules); the principal checks above still apply.
  if (view !== WALL_LINK_HOME_VIEW || !isHomeWallLinkScope(scope)) {
    return { ok: true };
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

/**
 * The creator's CURRENT view, as the read-time check needs it. `gone` means the
 * user no longer exists; `readableSystemIds` is `null` when the directory
 * cannot tell which systems the creator reads.
 */
export type WallLinkCreatorView =
  | { state: "gone" }
  | {
      state: "known";
      userId: string;
      name: string;
      roles: readonly string[];
      accessRules: readonly string[];
      teamIds: readonly string[];
      readableSystemIds: ReadonlySet<string> | null;
    };

/** What a read may show: the narrowed scope, or why there is nothing to show. */
export type WallLinkAudience =
  | {
      ok: true;
      /** The frozen scope, narrowed to what the creator still holds. */
      scope: WallLinkScope;
      /** Extra filter on the systems the scope resolves to (`null` = none). */
      restrictSystemIds: ReadonlySet<string> | null;
    }
  | {
      ok: false;
      /** The creator keeps nothing the link may show: revoke it for good. */
      revoke: boolean;
    };

/**
 * PURE: narrow a link's FROZEN scope to what its creator can still see, at read
 * time. The create gate bounds a link by the creator's view THEN; this keeps it
 * bounded NOW (a removed team grant or role must not keep leaking names and
 * statuses to the URL).
 * - the creator no longer exists: revoke;
 * - `systems`: keep the systems the creator can still read; none left: revoke;
 *   when the directory cannot tell, fail closed without revoking (it may be a
 *   transient outage);
 * - `teams`: keep the teams the creator is still a member of (none: revoke) and
 *   restrict the teams' systems to what the creator can read (none: revoke).
 */
export function decideWallLinkAudience({
  view,
  scope,
  creator,
}: {
  view: WallLinkView;
  scope: WallLinkScope;
  creator: WallLinkCreatorView;
}): WallLinkAudience {
  if (creator.state === "gone") return { ok: false, revoke: true };
  // A contributed view's target is narrowed by the view's provider at read time
  // (it needs the target's own rules); the creator must still exist.
  if (view !== WALL_LINK_HOME_VIEW || !isHomeWallLinkScope(scope)) {
    return { ok: true, scope, restrictSystemIds: null };
  }
  if (scope.kind === "systems") {
    if (!creator.readableSystemIds) return { ok: false, revoke: false };
    const readable = creator.readableSystemIds;
    const kept = scope.systemIds.filter((id) => readable.has(id));
    if (kept.length === 0) return { ok: false, revoke: true };
    return {
      ok: true,
      scope: { kind: "systems", systemIds: kept },
      restrictSystemIds: null,
    };
  }
  const mine = new Set(creator.teamIds);
  const keptTeams = scope.teamIds.filter((id) => mine.has(id));
  if (keptTeams.length === 0) return { ok: false, revoke: true };
  if (creator.readableSystemIds && creator.readableSystemIds.size === 0) {
    return { ok: false, revoke: true };
  }
  return {
    ok: true,
    scope: { kind: "teams", teamIds: keptTeams },
    restrictSystemIds: creator.readableSystemIds,
  };
}

/**
 * PURE: one page of a name search over systems (case-insensitive substring,
 * sorted by name then id). The in-memory fallback of the picker when the
 * directory cannot search by itself.
 */
export function pageSystemOptions({
  systems,
  query,
  limit,
  offset,
}: {
  systems: ReadonlyArray<{ id: string; name: string }>;
  query: string | undefined;
  limit: number;
  offset: number;
}): SearchWallLinkSystemsOutput {
  const needle = (query ?? "").trim().toLowerCase();
  const matching = systems
    .filter((s) => needle === "" || s.name.toLowerCase().includes(needle))
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const page = matching.slice(offset, offset + limit);
  return {
    systems: page,
    total: matching.length,
    hasMore: offset + page.length < matching.length,
  };
}

/** PURE: the stored key of a client address (a hash, never the address). */
export function probeClientHash({ ip }: { ip: string | undefined }): string {
  return createHash("sha256")
    .update(ip && ip.length > 0 ? ip : "unknown", "utf8")
    .digest("hex");
}

/**
 * PURE: may this client address cause another `unavailable` answer? `count` is
 * how many it already caused in the current window.
 */
export function probeVerdict({
  count,
  windowStart,
  now,
  limit = WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE,
}: {
  count: number;
  windowStart: Date;
  now: Date;
  limit?: number;
}): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  if (count < limit) return { allowed: true };
  const resetMs = windowStart.getTime() + WALL_LINK_RATE_WINDOW_MS - now.getTime();
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil(resetMs / 1000)),
  };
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

/** Per-client count of `unavailable` answers (shared Postgres: every pod agrees). */
export interface WallLinkProbeStore {
  /** `unavailable` answers this client caused in the window containing `now`. */
  peek(args: { clientHash: string; now: Date }): Promise<number>;
  /** Count one `unavailable` answer; ONE atomic upsert. Returns the new count. */
  record(args: { clientHash: string; now: Date }): Promise<number>;
  /** Drop windows that ended before `before`. */
  purgeBefore(args: { before: Date }): Promise<number>;
}

export function createWallLinkProbeStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): WallLinkProbeStore {
  const t = schema.triageWallLinkProbes;
  return {
    async peek({ clientHash, now }) {
      const [row] = await db
        .select({ windowStart: t.windowStart, count: t.count })
        .from(t)
        .where(eq(t.clientHash, clientHash))
        .limit(1);
      if (!row) return 0;
      return row.windowStart.getTime() === rateWindowStart({ now }).getTime()
        ? row.count
        : 0;
    },

    async record({ clientHash, now }) {
      const windowStart = rateWindowStart({ now });
      const [row] = await db
        .insert(t)
        .values({ clientHash, windowStart, count: 1 })
        .onConflictDoUpdate({
          target: t.clientHash,
          set: {
            // Right-hand sides see the OLD row: same window -> +1, else restart.
            count: sql`case when ${t.windowStart} = ${windowStart.toISOString()}::timestamptz then ${t.count} + 1 else 1 end`,
            windowStart,
          },
        })
        .returning({ count: t.count });
      return row?.count ?? 1;
    },

    async purgeBefore({ before }) {
      const rows = await db
        .delete(t)
        .where(lt(t.windowStart, before))
        .returning({ clientHash: t.clientHash });
      return rows.length;
    },
  };
}

/**
 * The anonymous read, end to end (the handler is a thin shell around it):
 * per-client limit on `unavailable` answers -> parse -> look up by id -> verify
 * secret and lifecycle -> count the read on the shared row (rate limit +
 * lastUsedAt) -> re-validate the CREATOR's current view and narrow the frozen
 * scope to it (revoking a link that has nothing left) -> read the narrowed
 * scope through the trusted reader. Unknown, wrong, revoked and expired tokens
 * all answer `unavailable`; nothing is written for them except the client's
 * own `unavailable` counter.
 */
export async function readWallLinkSnapshot({
  token,
  store,
  resolveCreatorView,
  readWall,
  readView,
  environmentExists,
  probe,
  now,
}: {
  token: string;
  store: Pick<WallLinkStore, "findById" | "countRead" | "revoke">;
  /** The creator's CURRENT view; may throw (answered as `unavailable`, no revoke). */
  resolveCreatorView: (args: { userId: string }) => Promise<WallLinkCreatorView>;
  readWall: (args: {
    title: string;
    scope: HomeWallLinkScope;
    environmentId: string | null;
    restrictSystemIds: ReadonlySet<string> | null;
  }) => Promise<WallSnapshot>;
  /** Whether the environment a link is limited to is still there. */
  environmentExists: (args: { environmentId: string }) => Promise<boolean>;
  /**
   * Read a non-Home view (a dashboard) as the link's creator. Resolves to
   * `undefined` when no provider serves the view.
   */
  readView: (args: {
    view: WallLinkView;
    scope: WallLinkScope;
    creator: Extract<WallLinkCreatorView, { state: "known" }>;
    linkName: string;
    now: Date;
  }) => Promise<TriageWallViewRead | undefined>;
  /** Per-client limit for `unavailable` answers; omit to skip. */
  probe?: { clientHash: string; store: Pick<WallLinkProbeStore, "peek" | "record"> };
  now: Date;
}): Promise<GetWallLinkSnapshotOutput> {
  if (probe) {
    const seen = await probe.store.peek({ clientHash: probe.clientHash, now });
    const verdict = probeVerdict({
      count: seen,
      windowStart: rateWindowStart({ now }),
      now,
    });
    if (!verdict.allowed) {
      return { state: "rate_limited", retryAfterSeconds: verdict.retryAfterSeconds };
    }
  }

  const answer = await readOnce();
  if (answer.state === "unavailable" && probe) {
    try {
      await probe.store.record({ clientHash: probe.clientHash, now });
    } catch {
      // Counting is best effort; the answer is already decided.
    }
  }
  return answer;

  async function readOnce(): Promise<GetWallLinkSnapshotOutput> {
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
    let creator: WallLinkCreatorView;
    try {
      creator = await resolveCreatorView({ userId: row.createdByUserId });
    } catch {
      return { state: "unavailable" };
    }
    const audience = decideWallLinkAudience({
      view: row.view,
      scope: row.scope,
      creator,
    });
    if (!audience.ok) {
      if (audience.revoke) await store.revoke({ id: row.id });
      return { state: "unavailable" };
    }
    // Filtering by a deleted environment would hide every problem of one.
    if (
      row.environmentId !== null &&
      !(await environmentExists({ environmentId: row.environmentId }))
    ) {
      return { state: "scope_removed" };
    }
    if (row.view !== WALL_LINK_HOME_VIEW || !isHomeWallLinkScope(audience.scope)) {
      if (creator.state !== "known") return { state: "unavailable" };
      let read: TriageWallViewRead | undefined;
      try {
        read = await readView({
          view: row.view,
          scope: audience.scope,
          creator,
          linkName: row.name,
          now,
        });
      } catch {
        return { state: "unavailable" };
      }
      if (!read) return { state: "unavailable" };
      if (read.state === "unavailable") {
        if (read.revoke) await store.revoke({ id: row.id });
        return { state: "unavailable" };
      }
      return {
        state: "view",
        view: {
          view: row.view,
          title: read.title ?? row.name,
          generatedAt: now.toISOString(),
          payload: read.payload,
        },
      };
    }
    const snapshot = await readWall({
      title: row.name,
      scope: audience.scope,
      environmentId: row.environmentId,
      restrictSystemIds: audience.restrictSystemIds,
    });
    return { state: "ok", snapshot };
  }
}
