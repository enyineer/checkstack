import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { RealUser, SafeDatabase } from "@checkstack/backend-api";
import {
  MAX_ACTIVE_PERSONAL_ACCESS_TOKENS,
  PERSONAL_ACCESS_TOKEN_PREFIX,
  type PersonalAccessToken,
  type PersonalAccessTokenStatus,
} from "@checkstack/auth-common";
import * as schema from "./schema";
import { safeSecretEquals } from "./utils/secret-compare";
import { OAUTH_PRINCIPAL_MARKER } from "./oauth-branch";

const DAY_MS = 86_400_000;
/** A token's lastUsedAt is written at most once per this interval. */
export const PAT_LAST_USED_THROTTLE_MS = 60_000;
/** UUID length (8-4-4-4-12 with dashes). */
const TOKEN_ID_LENGTH = 36;

/**
 * Marker set on a principal authenticated by a personal access token. Lets
 * handlers tell a PAT request from a browser session (e.g. a token must not
 * mint another token).
 */
export const PAT_PRINCIPAL_MARKER = "personalAccessTokenId";

/** Hex SHA-256 of a token secret (the secret is 256 random bits). */
export function hashPersonalAccessTokenSecret({
  secret,
}: {
  secret: string;
}): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/** Generate a new token. The full `token` is returned to the user once. */
export function generatePersonalAccessToken(): {
  id: string;
  secret: string;
  token: string;
  prefix: string;
  tokenHash: string;
} {
  const id = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  return {
    id,
    secret,
    token: `${PERSONAL_ACCESS_TOKEN_PREFIX}${id}_${secret}`,
    prefix: `${PERSONAL_ACCESS_TOKEN_PREFIX}${id.slice(0, 8)}`,
    tokenHash: hashPersonalAccessTokenSecret({ secret }),
  };
}

/**
 * PURE: parse `Authorization: Bearer ckpat_<id>_<secret>`. Returns undefined
 * for any other header (another branch may handle it) or a malformed token.
 */
export function parsePersonalAccessToken({
  authorization,
}: {
  authorization: string | null | undefined;
}): { id: string; secret: string } | undefined {
  const bearer = "Bearer ";
  if (!authorization?.startsWith(bearer + PERSONAL_ACCESS_TOKEN_PREFIX)) {
    return undefined;
  }
  const rest = authorization.slice(
    bearer.length + PERSONAL_ACCESS_TOKEN_PREFIX.length,
  );
  if (rest.charAt(TOKEN_ID_LENGTH) !== "_") return undefined;
  const id = rest.slice(0, TOKEN_ID_LENGTH);
  const secret = rest.slice(TOKEN_ID_LENGTH + 1);
  if (!/^[0-9a-f-]{36}$/i.test(id) || secret.length === 0) return undefined;
  return { id, secret };
}

/** PURE: lifecycle status of a stored token at `now`. */
export function personalAccessTokenStatus({
  expiresAt,
  revokedAt,
  now,
}: {
  expiresAt: Date;
  revokedAt: Date | null;
  now: Date;
}): PersonalAccessTokenStatus {
  if (revokedAt) return "revoked";
  if (expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

/**
 * PURE: does the presented secret authenticate this stored token at `now`?
 * Revoked and expired tokens never authenticate, even with the right secret.
 */
export function verifyPersonalAccessToken({
  row,
  secret,
  now,
}: {
  row: { tokenHash: string; expiresAt: Date; revokedAt: Date | null };
  secret: string;
  now: Date;
}):
  | { ok: true }
  | { ok: false; reason: "revoked" | "expired" | "mismatch" } {
  const matches = safeSecretEquals({
    presented: hashPersonalAccessTokenSecret({ secret }),
    expected: row.tokenHash,
  });
  if (!matches) return { ok: false, reason: "mismatch" };
  const status = personalAccessTokenStatus({ ...row, now });
  if (status !== "active") return { ok: false, reason: status };
  return { ok: true };
}

/** PURE: should this request write lastUsedAt (throttled per token)? */
export function shouldTouchLastUsed({
  lastUsedAt,
  now,
}: {
  lastUsedAt: Date | null;
  now: Date;
}): boolean {
  return (
    !lastUsedAt ||
    now.getTime() - lastUsedAt.getTime() >= PAT_LAST_USED_THROTTLE_MS
  );
}

/**
 * PURE: the principal a token authenticates. It is the OWNER's live principal
 * (roles, access rules, teams resolved for this request) plus a marker; the
 * token can never carry more than its owner currently holds, and loses
 * whatever the owner loses on the very next request.
 */
export function toPersonalAccessTokenPrincipal({
  owner,
  tokenId,
}: {
  owner: RealUser;
  tokenId: string;
}): RealUser {
  return { ...owner, [PAT_PRINCIPAL_MARKER]: tokenId };
}

/** Was this principal authenticated by a personal access token? */
export function isPersonalAccessTokenPrincipal(user: RealUser): boolean {
  return typeof user[PAT_PRINCIPAL_MARKER] === "string";
}

/**
 * PURE: may this caller mint a token? Only an interactive user session may:
 * a PAT or an OAuth (MCP) bearer must never mint a longer-lived credential.
 */
export function canMintPersonalAccessToken({
  user,
}: {
  user: RealUser;
}): { allowed: true } | { allowed: false; message: string } {
  if (isPersonalAccessTokenPrincipal(user)) {
    return {
      allowed: false,
      message: "A personal access token cannot create another token.",
    };
  }
  if (user[OAUTH_PRINCIPAL_MARKER] === true) {
    return {
      allowed: false,
      message: "An OAuth (MCP) token cannot create a personal access token.",
    };
  }
  return { allowed: true };
}

type PatRow = typeof schema.personalAccessToken.$inferSelect;

function toDto({ row, now }: { row: PatRow; now: Date }): PersonalAccessToken {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
    status: personalAccessTokenStatus({ ...row, now }),
  };
}

/** Postgres-backed token store (shared DB: every pod answers the same). */
export function createPersonalAccessTokenStore({
  db,
  now = () => new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  now?: () => Date;
}) {
  const t = schema.personalAccessToken;
  return {
    async create({
      userId,
      name,
      expiresInDays,
    }: {
      userId: string;
      name: string;
      expiresInDays: number;
    }): Promise<{ token: string; personalAccessToken: PersonalAccessToken }> {
      const at = now();
      const active = await db
        .select({ id: t.id })
        .from(t)
        .where(
          and(eq(t.userId, userId), isNull(t.revokedAt), gt(t.expiresAt, at)),
        );
      if (active.length >= MAX_ACTIVE_PERSONAL_ACCESS_TOKENS) {
        throw new Error(
          `You already have ${MAX_ACTIVE_PERSONAL_ACCESS_TOKENS} active tokens. Revoke one first.`,
        );
      }
      const generated = generatePersonalAccessToken();
      const [row] = await db
        .insert(t)
        .values({
          id: generated.id,
          userId,
          name,
          prefix: generated.prefix,
          tokenHash: generated.tokenHash,
          createdAt: at,
          expiresAt: new Date(at.getTime() + expiresInDays * DAY_MS),
        })
        .returning();
      return {
        token: generated.token,
        personalAccessToken: toDto({ row, now: at }),
      };
    },

    async list({ userId }: { userId: string }): Promise<PersonalAccessToken[]> {
      const at = now();
      const rows = await db
        .select()
        .from(t)
        .where(eq(t.userId, userId))
        .orderBy(desc(t.createdAt));
      return rows.map((row) => toDto({ row, now: at }));
    },

    /** Revoke the caller's OWN token; another user's id matches nothing. */
    async revoke({
      userId,
      id,
    }: {
      userId: string;
      id: string;
    }): Promise<boolean> {
      const updated = await db
        .update(t)
        .set({ revokedAt: now() })
        .where(and(eq(t.id, id), eq(t.userId, userId), isNull(t.revokedAt)))
        .returning({ id: t.id });
      return updated.length > 0;
    },

    /** The stored row for authentication (any owner, any state). */
    async findForAuth({ id }: { id: string }): Promise<PatRow | undefined> {
      const [row] = await db.select().from(t).where(eq(t.id, id)).limit(1);
      return row;
    },

    async touchLastUsed({ id }: { id: string }): Promise<void> {
      await db.update(t).set({ lastUsedAt: now() }).where(eq(t.id, id));
    },
  };
}

export type PersonalAccessTokenStore = ReturnType<
  typeof createPersonalAccessTokenStore
>;
