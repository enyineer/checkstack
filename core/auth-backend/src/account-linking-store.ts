import { timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  isPlaceholderEmail,
  type AccountLinkRequest,
  type BoundLinkIntent,
  type IdentityAuditAction,
  type IdentityAuditEvent,
  type LinkRequestStatus,
  LinkRequestStatusSchema,
  IdentityAuditActionSchema,
  LINK_FLOW_TTL_MS,
} from "@checkstack/auth-common";
import * as schema from "./schema";
import { revokeEveryCredentialOfUser } from "./account-sessions";
import {
  decideExternalLogin,
  shouldMarkEmailVerified,
  type ExternalLoginDecision,
  type LinkIntentFact,
} from "./external-login";

/**
 * Durable state of account linking: link intents (Connect), link requests
 * (admin approval), the identity audit trail and email verification. Every
 * function takes the database explicitly so the same code runs from the RPC
 * router, the better-auth hooks and the break-glass CLI, and is exercised
 * against real Postgres in `account-linking-store.it.test.ts`.
 *
 * All state lives in shared Postgres tables, so every pod reads the same
 * answer (state-and-scale).
 */

type Db = SafeDatabase<typeof schema>;
/** A transaction or the database itself. */
type Runner = Pick<
  Db,
  "select" | "selectDistinct" | "insert" | "update" | "delete"
>;

/** How long a Connect may take between "Connect" and the IdP's answer. */
export const LINK_INTENT_TTL_MS = 10 * 60 * 1000;
/** How long a link request stays approvable. */
export const LINK_REQUEST_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export async function hashLinkIntentToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Buffer.from(digest).toString("hex");
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64url");
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export async function recordIdentityAudit({
  runner,
  actorId,
  action,
  targetUserId,
  details,
  now = new Date(),
}: {
  runner: Runner;
  actorId: string;
  action: IdentityAuditAction;
  targetUserId: string | undefined;
  details: Record<string, unknown>;
  now?: Date;
}): Promise<void> {
  await runner.insert(schema.identityAuditEvent).values({
    id: crypto.randomUUID(),
    createdAt: now,
    actorId,
    action,
    targetUserId: targetUserId ?? null,
    details,
  });
}

export async function listIdentityAuditEvents({
  db,
  limit,
}: {
  db: Db;
  limit: number;
}): Promise<IdentityAuditEvent[]> {
  const rows = await db
    .select()
    .from(schema.identityAuditEvent)
    .orderBy(desc(schema.identityAuditEvent.createdAt))
    .limit(limit);
  const userIds = [
    ...new Set(
      rows.flatMap((r) =>
        [r.actorId, r.targetUserId].filter((id): id is string => !!id),
      ),
    ),
  ];
  const names = await userNames({ db, userIds });
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    actorId: r.actorId,
    actorName: names.get(r.actorId) ?? null,
    action: IdentityAuditActionSchema.parse(r.action),
    targetUserId: r.targetUserId,
    targetUserName: r.targetUserId ? (names.get(r.targetUserId) ?? null) : null,
    details: r.details,
  }));
}

async function userNames({
  db,
  userIds,
}: {
  db: Db;
  userIds: string[];
}): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ id: schema.user.id, name: schema.user.name })
    .from(schema.user)
    .where(inArray(schema.user.id, userIds));
  return new Map(rows.map((r) => [r.id, r.name]));
}

// ---------------------------------------------------------------------------
// Link intents (case (a): Connect while signed in)
// ---------------------------------------------------------------------------

export async function createLinkIntent({
  db,
  userId,
  sessionId,
  providerId,
  now = new Date(),
}: {
  db: Db;
  userId: string;
  sessionId: string | undefined;
  providerId: string;
  now?: Date;
}): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + LINK_INTENT_TTL_MS);
  // Opportunistic prune: intents are short-lived and tiny.
  await db
    .delete(schema.accountLinkIntent)
    .where(lt(schema.accountLinkIntent.expiresAt, now));
  await db.insert(schema.accountLinkIntent).values({
    tokenHash: await hashLinkIntentToken(token),
    userId,
    sessionId: sessionId ?? null,
    providerId,
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

/** Constant-time equality of two hex digests. */
function digestsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The stored facts of a link intent that decide whether it may be used. */
export interface LinkIntentRowFacts {
  providerId: string;
  expiresAt: Date;
  sessionId: string | null;
  bindingHash: string | null;
}

/**
 * Whether a browser request may BIND this intent (`bindLinkIntent`): the
 * request must carry the live session that minted it, for the provider it was
 * minted for, before expiry, and it must not be bound yet. Pure, so every
 * branch is pinned by `link-intent-binding.test.ts`.
 */
export function mayBindLinkIntent({
  row,
  providerId,
  requestSessionId,
  now,
}: {
  row: LinkIntentRowFacts | undefined;
  providerId: string;
  /** Session of the browser request, verified against the database. */
  requestSessionId: string | undefined;
  now: Date;
}): boolean {
  if (!row) return false;
  if (row.providerId !== providerId) return false;
  if (row.expiresAt.getTime() <= now.getTime()) return false;
  if (row.bindingHash !== null) return false;
  if (!row.sessionId || !requestSessionId) return false;
  return row.sessionId === requestSessionId;
}

/**
 * Whether a consumed intent row may complete a Connect: right provider, not
 * expired, and the presented binding matches the one stored when the minting
 * browser bound it. An intent that was never bound, or a missing or wrong
 * binding, is invalid: the token alone proves nothing (it travels in URLs and
 * the SAML RelayState). Pure (session liveness is checked by the caller).
 */
export function isLinkIntentUsable({
  row,
  providerId,
  presentedBindingHash,
  now,
}: {
  row: LinkIntentRowFacts | undefined;
  providerId: string;
  presentedBindingHash: string | undefined;
  now: Date;
}): boolean {
  if (!row) return false;
  if (row.providerId !== providerId) return false;
  if (row.expiresAt.getTime() <= now.getTime()) return false;
  if (!row.bindingHash || !presentedBindingHash) return false;
  return digestsEqual(row.bindingHash, presentedBindingHash);
}

/**
 * Bind an intent to the browser that carries it: allowed once, only for a
 * request whose (database-verified) session is the one that minted the
 * intent. Returns the binding secret the strategy keeps for the identity
 * provider's answer (in the same request, or an HttpOnly cookie). Only its
 * SHA-256 is stored. The conditional update makes a concurrent second bind
 * on another pod lose.
 */
export async function bindLinkIntent({
  runner,
  token,
  providerId,
  requestSessionId,
  now = new Date(),
}: {
  runner: Runner;
  token: string;
  providerId: string;
  requestSessionId: string | undefined;
  now?: Date;
}): Promise<{ kind: "bound"; binding: string } | { kind: "refused" }> {
  const tokenHash = await hashLinkIntentToken(token);
  const [row] = await runner
    .select()
    .from(schema.accountLinkIntent)
    .where(eq(schema.accountLinkIntent.tokenHash, tokenHash))
    .limit(1);
  if (!mayBindLinkIntent({ row, providerId, requestSessionId, now })) {
    return { kind: "refused" };
  }
  const binding = randomToken();
  const [updated] = await runner
    .update(schema.accountLinkIntent)
    .set({ bindingHash: await hashLinkIntentToken(binding) })
    .where(
      and(
        eq(schema.accountLinkIntent.tokenHash, tokenHash),
        isNull(schema.accountLinkIntent.bindingHash),
      ),
    )
    .returning({ tokenHash: schema.accountLinkIntent.tokenHash });
  if (!updated) return { kind: "refused" };
  return { kind: "bound", binding };
}

/**
 * Consume an intent exactly once (delete-returning, so two pods racing on the
 * same token cannot both use it). Valid only for the provider it was minted
 * for, before its expiry, with the browser binding of the minting session,
 * while that session is still alive. A failed attempt still consumes it.
 */
export async function consumeLinkIntent({
  runner,
  token,
  binding,
  providerId,
  now = new Date(),
}: {
  runner: Runner;
  token: string;
  /** Binding from `bindLinkIntent`; undefined is always invalid. */
  binding: string | undefined;
  providerId: string;
  now?: Date;
}): Promise<{ fact: LinkIntentFact; sessionId: string | undefined }> {
  const [row] = await runner
    .delete(schema.accountLinkIntent)
    .where(
      eq(schema.accountLinkIntent.tokenHash, await hashLinkIntentToken(token)),
    )
    .returning();
  const presentedBindingHash = binding
    ? await hashLinkIntentToken(binding)
    : undefined;
  if (!row || !isLinkIntentUsable({ row, providerId, presentedBindingHash, now })) {
    return { fact: { kind: "invalid" }, sessionId: undefined };
  }
  if (!row.sessionId) return { fact: { kind: "invalid" }, sessionId: undefined };
  const [session] = await runner
    .select({ id: schema.session.id })
    .from(schema.session)
    .where(
      and(
        eq(schema.session.id, row.sessionId),
        eq(schema.session.userId, row.userId),
        gt(schema.session.expiresAt, now),
      ),
    )
    .limit(1);
  if (!session) return { fact: { kind: "invalid" }, sessionId: undefined };
  return { fact: { kind: "valid", userId: row.userId }, sessionId: row.sessionId };
}

// ---------------------------------------------------------------------------
// Link flows (case (d): the owner approves with a code, see link-by-code.ts)
// ---------------------------------------------------------------------------

/**
 * Start the browser flow of a pending link request. Returns the token for the
 * cookie; only its SHA-256 is stored.
 */
export async function createLinkFlow({
  runner,
  requestId,
  now = new Date(),
}: {
  runner: Runner;
  requestId: string;
  now?: Date;
}): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + LINK_FLOW_TTL_MS);
  // Opportunistic prune: flows are short-lived and tiny.
  await runner
    .delete(schema.accountLinkFlow)
    .where(lt(schema.accountLinkFlow.expiresAt, now));
  await runner.insert(schema.accountLinkFlow).values({
    tokenHash: await hashLinkIntentToken(token),
    requestId,
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

// ---------------------------------------------------------------------------
// Link requests (case (b): admin approval)
// ---------------------------------------------------------------------------

/**
 * Record (or refresh) the request to link `(providerId, accountId)` to
 * `targetUserId`. A pending request is refreshed; a denied one stays denied
 * until it expires (so a denied identity cannot re-spam the queue); an
 * expired or previously approved one is re-opened.
 */
export async function upsertLinkRequest({
  runner,
  providerId,
  accountId,
  assertedEmail,
  assertedName,
  targetUserId,
  now = new Date(),
}: {
  runner: Runner;
  providerId: string;
  accountId: string;
  assertedEmail: string;
  assertedName: string | undefined;
  targetUserId: string;
  now?: Date;
}): Promise<{ id: string; status: LinkRequestStatus }> {
  const expiresAt = new Date(now.getTime() + LINK_REQUEST_TTL_MS);
  const where = and(
    eq(schema.accountLinkRequest.providerId, providerId),
    eq(schema.accountLinkRequest.accountId, accountId),
    eq(schema.accountLinkRequest.targetUserId, targetUserId),
  );
  const [existing] = await runner
    .select()
    .from(schema.accountLinkRequest)
    .where(where)
    .limit(1);
  if (!existing) {
    const id = crypto.randomUUID();
    const [inserted] = await runner
      .insert(schema.accountLinkRequest)
      .values({
        id,
        providerId,
        accountId,
        assertedEmail,
        assertedName: assertedName ?? null,
        targetUserId,
        status: "pending",
        createdAt: now,
        updatedAt: now,
        expiresAt,
      })
      .onConflictDoNothing()
      .returning({ id: schema.accountLinkRequest.id });
    if (inserted) return { id: inserted.id, status: "pending" };
    // Lost a race with another pod: the row exists now.
    return upsertLinkRequest({
      runner,
      providerId,
      accountId,
      assertedEmail,
      assertedName,
      targetUserId,
      now,
    });
  }
  const expired = existing.expiresAt.getTime() <= now.getTime();
  if (existing.status === "denied" && !expired) {
    return { id: existing.id, status: "denied" };
  }
  await runner
    .update(schema.accountLinkRequest)
    .set({
      assertedEmail,
      assertedName: assertedName ?? null,
      status: "pending",
      updatedAt: now,
      expiresAt,
      ...(existing.status === "pending"
        ? {}
        : { createdAt: now, decidedAt: null, decidedBy: null }),
    })
    .where(eq(schema.accountLinkRequest.id, existing.id));
  return { id: existing.id, status: "pending" };
}

export async function listLinkRequests({
  db,
  status,
  limit,
  ids,
  now = new Date(),
}: {
  db: Db;
  status: LinkRequestStatus | undefined;
  limit: number;
  ids?: string[];
  now?: Date;
}): Promise<AccountLinkRequest[]> {
  const rows = await db
    .select({
      request: schema.accountLinkRequest,
      targetUserName: schema.user.name,
      targetUserEmail: schema.user.email,
    })
    .from(schema.accountLinkRequest)
    .innerJoin(
      schema.user,
      eq(schema.user.id, schema.accountLinkRequest.targetUserId),
    )
    .where(
      and(
        status ? eq(schema.accountLinkRequest.status, status) : undefined,
        ids ? inArray(schema.accountLinkRequest.id, ids) : undefined,
      ),
    )
    .orderBy(desc(schema.accountLinkRequest.updatedAt))
    .limit(limit);
  return rows.map(({ request, targetUserName, targetUserEmail }) => ({
    id: request.id,
    providerId: request.providerId,
    accountId: request.accountId,
    assertedEmail: request.assertedEmail,
    assertedName: request.assertedName,
    targetUserId: request.targetUserId,
    targetUserName,
    targetUserEmail,
    status: LinkRequestStatusSchema.parse(request.status),
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    expiresAt: request.expiresAt,
    expired:
      request.status === "pending" &&
      request.expiresAt.getTime() <= now.getTime(),
    decidedAt: request.decidedAt,
    decidedBy: request.decidedBy,
  }));
}

export type LinkRequestDecisionOutcome =
  | "approved"
  | "denied"
  | "not-found"
  | "not-pending"
  | "expired"
  | "identity-owned-by-other-user"
  /** The caller may not approve a link onto this (more privileged) user. */
  | "forbidden";

/**
 * The `mayApproveForTarget` of a caller with shell access to the server (the
 * break-glass CLI): every target. Never pass it from an RPC handler.
 */
export const allowAnyLinkTarget = async (): Promise<boolean> => true;

/**
 * Approve or deny link requests. Approval writes the account row, so the
 * identity's next sign-in resolves straight to the target user. Every
 * decision is audited with the actor (`cli` for the break-glass script).
 */
export async function decideLinkRequests({
  db,
  ids,
  decision,
  actorId,
  mayApproveForTarget,
  onSessionsRevoked,
  now = new Date(),
}: {
  db: Db;
  ids: readonly string[];
  decision: "approve" | "deny";
  actorId: string;
  /**
   * Delegation guard: whether the actor may link an identity onto this target
   * user (see `mayActAsUser` in delegation.ts). Approval of a request whose
   * target fails it is reported as `forbidden`; denying is always allowed.
   * REQUIRED, so a new caller cannot forget it and approve fail-open: the
   * break-glass CLI (shell access to the server) passes an explicit
   * `allowAnyLinkTarget`.
   */
  mayApproveForTarget: (targetUserId: string) => Promise<boolean>;
  /**
   * Browser sessions ended because an approval took over an account still on
   * its administrator-set password (`takeOverBootstrapAccount`); the caller
   * marks them revoked in the shared auth cache.
   */
  onSessionsRevoked: (sessionIds: string[]) => Promise<void>;
  now?: Date;
}): Promise<Array<{ id: string; outcome: LinkRequestDecisionOutcome }>> {
  const results: Array<{ id: string; outcome: LinkRequestDecisionOutcome }> =
    [];
  for (const id of ids) {
    const revokedSessionIds: string[] = [];
    const outcome = await db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(schema.accountLinkRequest)
        .where(eq(schema.accountLinkRequest.id, id))
        .for("update")
        .limit(1);
      if (!request) return "not-found" as const;
      if (request.status !== "pending") return "not-pending" as const;
      if (request.expiresAt.getTime() <= now.getTime()) {
        return "expired" as const;
      }
      if (
        decision === "approve" &&
        !(await mayApproveForTarget(request.targetUserId))
      ) {
        return "forbidden" as const;
      }
      if (decision === "approve") {
        const [owner] = await tx
          .select({ userId: schema.account.userId })
          .from(schema.account)
          .where(
            and(
              eq(schema.account.providerId, request.providerId),
              eq(schema.account.accountId, request.accountId),
            ),
          )
          .limit(1);
        if (owner && owner.userId !== request.targetUserId) {
          return "identity-owned-by-other-user" as const;
        }
        if (!owner) {
          await tx.insert(schema.account).values({
            id: crypto.randomUUID(),
            accountId: request.accountId,
            providerId: request.providerId,
            userId: request.targetUserId,
            createdAt: now,
            updatedAt: now,
          });
        }
        // An administrator approved the real person's identity: the account
        // is theirs now, so nothing done through an administrator-set
        // password may outlive the approval.
        const takeover = await takeOverBootstrapAccount({
          runner: tx,
          userId: request.targetUserId,
          reason: "external-identity-linked",
          keepAccount: {
            providerId: request.providerId,
            accountId: request.accountId,
          },
          now,
        });
        revokedSessionIds.push(...takeover.revokedSessionIds);
      }
      await tx
        .update(schema.accountLinkRequest)
        .set({
          status: decision === "approve" ? "approved" : "denied",
          decidedAt: now,
          decidedBy: actorId,
          updatedAt: now,
        })
        .where(eq(schema.accountLinkRequest.id, id));
      await recordIdentityAudit({
        runner: tx,
        actorId,
        action:
          decision === "approve"
            ? "link-request-approved"
            : "link-request-denied",
        targetUserId: request.targetUserId,
        details: {
          requestId: id,
          providerId: request.providerId,
          accountId: request.accountId,
          assertedEmail: request.assertedEmail,
        },
        now,
      });
      return decision === "approve" ? ("approved" as const) : ("denied" as const);
    });
    if (revokedSessionIds.length > 0) await onSessionsRevoked(revokedSessionIds);
    results.push({ id, outcome });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Email verification
// ---------------------------------------------------------------------------

export type MarkEmailVerifiedOutcome =
  | "verified"
  | "already-verified"
  | "placeholder"
  | "not-found"
  /** The caller may not vouch for this (more privileged) user's address. */
  | "forbidden";

/** Admin "Mark email verified" (single and bulk), audited per user. */
export async function markEmailsVerified({
  db,
  userIds,
  actorId,
  forbiddenUserIds = new Set(),
  now = new Date(),
}: {
  db: Db;
  userIds: readonly string[];
  actorId: string;
  /** Delegation guard: users the actor may not act on (reported `forbidden`). */
  forbiddenUserIds?: ReadonlySet<string>;
  now?: Date;
}): Promise<Array<{ userId: string; outcome: MarkEmailVerifiedOutcome }>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return [];
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: schema.user.id,
        email: schema.user.email,
        emailVerified: schema.user.emailVerified,
      })
      .from(schema.user)
      .where(inArray(schema.user.id, unique));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const results: Array<{ userId: string; outcome: MarkEmailVerifiedOutcome }> =
      [];
    const toVerify: string[] = [];
    for (const userId of unique) {
      const row = byId.get(userId);
      if (!row) results.push({ userId, outcome: "not-found" });
      else if (forbiddenUserIds.has(userId)) {
        results.push({ userId, outcome: "forbidden" });
      } else if (isPlaceholderEmail({ email: row.email })) {
        results.push({ userId, outcome: "placeholder" });
      } else if (row.emailVerified) {
        results.push({ userId, outcome: "already-verified" });
      } else {
        toVerify.push(userId);
        results.push({ userId, outcome: "verified" });
      }
    }
    if (toVerify.length > 0) {
      await tx
        .update(schema.user)
        .set({ emailVerified: true, updatedAt: now })
        .where(inArray(schema.user.id, toVerify));
      for (const userId of toVerify) {
        await recordIdentityAudit({
          runner: tx,
          actorId,
          action: "email-marked-verified",
          targetUserId: userId,
          details: { email: byId.get(userId)?.email },
          now,
        });
      }
    }
    return results;
  });
}

/** The user signed in: an admin invite no longer vouches for linking. */
export async function clearInvitedPending({
  runner,
  userId,
}: {
  runner: Runner;
  userId: string;
}): Promise<void> {
  await runner
    .update(schema.user)
    .set({ invitedPending: false })
    .where(
      and(eq(schema.user.id, userId), eq(schema.user.invitedPending, true)),
    );
}

// ---------------------------------------------------------------------------
// Administrator-set passwords (the bootstrap state)
// ---------------------------------------------------------------------------

/** Why a bootstrap account was taken over (audited). */
export type BootstrapTakeoverReason =
  | "external-identity-linked"
  | "directory-roles-added";

/** Whether `userId` still runs on an administrator-set password. */
export async function hasAdminSetPassword({
  runner,
  userId,
}: {
  runner: Runner;
  userId: string;
}): Promise<boolean> {
  const [row] = await runner
    .select({ adminSetPassword: schema.user.adminSetPassword })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);
  return row?.adminSetPassword ?? false;
}

/**
 * Policy (security re-check M4): a password an administrator chose for a user
 * is a bootstrap credential someone else knows, and EVERYTHING done through
 * it may have been done by that someone: a session, a password changed from
 * that session, a personal access token, an OAuth / MCP grant, an OAuth client.
 * When the account becomes the real person's - the first external identity
 * linked WITHOUT a session of this account (an invite's auto-link, an
 * approved link request), or directory role sync adds roles - all of it is
 * revoked in the caller's transaction: the password account, every other
 * sign-in method except the one taking over (`keepAccount`), every session,
 * token, grant and owned OAuth client. The state is then cleared and the
 * takeover audited. A no-op (and `taken: false`) when the user is not in the
 * bootstrap state. Pinned by `bootstrap-takeover.it.test.ts`.
 */
export async function takeOverBootstrapAccount({
  runner,
  userId,
  reason,
  keepAccount,
  now = new Date(),
}: {
  runner: Runner;
  userId: string;
  reason: BootstrapTakeoverReason;
  /** The identity that takes the account over (kept). */
  keepAccount: { providerId: string; accountId: string } | undefined;
  now?: Date;
}): Promise<{ taken: boolean; revokedSessionIds: string[] }> {
  // Cheap read first: almost every caller is not in the bootstrap state.
  if (!(await hasAdminSetPassword({ runner, userId }))) {
    return { taken: false, revokedSessionIds: [] };
  }
  // Conditional clear: exactly one concurrent takeover proceeds.
  const cleared = await runner
    .update(schema.user)
    .set({ adminSetPassword: false })
    .where(
      and(eq(schema.user.id, userId), eq(schema.user.adminSetPassword, true)),
    )
    .returning({ id: schema.user.id });
  if (cleared.length === 0) return { taken: false, revokedSessionIds: [] };

  const accounts = await runner
    .select({
      id: schema.account.id,
      providerId: schema.account.providerId,
      accountId: schema.account.accountId,
    })
    .from(schema.account)
    .where(eq(schema.account.userId, userId));
  const removedAccounts = accounts.filter(
    (a) =>
      !keepAccount ||
      a.providerId !== keepAccount.providerId ||
      a.accountId !== keepAccount.accountId,
  );
  if (removedAccounts.length > 0) {
    await runner.delete(schema.account).where(
      inArray(
        schema.account.id,
        removedAccounts.map((a) => a.id),
      ),
    );
  }

  const revoked = await revokeEveryCredentialOfUser({
    tx: runner,
    userId,
    now,
  });
  await recordIdentityAudit({
    runner,
    actorId: "system",
    action: "admin-set-password-removed",
    targetUserId: userId,
    details: {
      reason,
      removedSignInMethods: removedAccounts.map((a) => a.providerId),
      endedSessions: revoked.browserSessionIds.length,
      revokedPersonalAccessTokens: revoked.personalAccessTokenIds.length,
      revokedOAuthClients: revoked.oauthClientIds.length,
      disabledOwnedOAuthClients: revoked.ownedOAuthClientIds.length,
    },
    now,
  });
  return { taken: true, revokedSessionIds: revoked.browserSessionIds };
}

// ---------------------------------------------------------------------------
// External sign-in (LDAP, SAML, custom strategies)
// ---------------------------------------------------------------------------

export type ExternalLoginOutcome =
  | {
      kind: "signed-in";
      userId: string;
      /** The id the external account is stored under. */
      accountId: string;
      created: boolean;
      linked: boolean;
      /**
       * Browser sessions ended because an administrator-set password was
       * removed (the caller marks them revoked in the shared cache).
       */
      revokedSessionIds: string[];
    }
  | {
      kind: "link-request";
      requestId: string;
      status: LinkRequestStatus;
      /**
       * Token of the browser flow (cookie) that lets the owner approve with a
       * code. Only for a pending request: a denied one stays denied.
       */
      linkFlowToken: string | undefined;
    }
  | { kind: "refused"; reason: "intent-invalid" | "identity-owned-by-other-user" }
  | { kind: "registration-disabled" }
  /** Unknown person, and the strategy does not create accounts. */
  | { kind: "no-account" };

/**
 * The account an authenticated external identity already has: the exact id, else
 * the first of `previousAccountIds` that matches without regard to letter case.
 * An account found under another id than `accountId` moves to it, so the person
 * is recognized from then on; one that differs only in case keeps its id (pods
 * of an older version compare exactly).
 */
async function findExternalAccount({
  db,
  providerId,
  accountId,
  previousAccountIds,
  now,
}: {
  db: Db;
  providerId: string;
  accountId: string;
  previousAccountIds: readonly string[];
  now: Date;
}): Promise<{ userId: string; accountId: string } | undefined> {
  const [exact] = await db
    .select({ userId: schema.account.userId, accountId: schema.account.accountId })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.providerId, providerId),
        eq(schema.account.accountId, accountId),
      ),
    )
    .limit(1);
  if (exact) return exact;
  const candidates = [
    ...new Set(previousAccountIds.map((id) => id.toLowerCase())),
  ];
  if (candidates.length === 0) return undefined;
  const lowered = sql<string>`lower(${schema.account.accountId})`;
  const rows = await db
    .select({
      id: schema.account.id,
      userId: schema.account.userId,
      accountId: schema.account.accountId,
    })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.providerId, providerId),
        inArray(lowered, candidates),
      ),
    )
    .orderBy(asc(schema.account.createdAt), asc(schema.account.id));
  const found = candidates
    .map((candidate) =>
      rows.find((row) => row.accountId.toLowerCase() === candidate),
    )
    .find((row) => row !== undefined);
  if (!found) return undefined;
  if (found.accountId.toLowerCase() === accountId.toLowerCase()) return found;
  await db
    .update(schema.account)
    .set({ accountId, updatedAt: now })
    .where(eq(schema.account.id, found.id));
  return { userId: found.userId, accountId };
}

/**
 * Resolve an external sign-in to a user and apply the side effects of the
 * decision (create, link, link request), then refresh email verification.
 * Role sync and profile updates stay with the caller.
 */
export async function applyExternalLogin({
  db,
  providerId,
  accountId,
  email,
  name,
  password,
  issuer,
  linkIntent: presentedIntent,
  emailIsPlaceholder,
  previousAccountIds = [],
  createIfMissing = true,
  isRegistrationAllowed,
  now = new Date(),
}: {
  db: Db;
  providerId: string;
  accountId: string;
  email: string;
  name: string;
  password: string | undefined;
  issuer: string | undefined;
  /** A Connect: the token plus its browser binding (`bindLinkIntent`). */
  linkIntent: BoundLinkIntent | undefined;
  emailIsPlaceholder: boolean;
  /** Ids an earlier version stored for this identity (any letter case). */
  previousAccountIds?: readonly string[] | undefined;
  /** `false`: refuse an unknown person instead of creating a user. */
  createIfMissing?: boolean;
  isRegistrationAllowed: () => Promise<boolean>;
  now?: Date;
}): Promise<ExternalLoginOutcome> {
  const consumed = presentedIntent
    ? await consumeLinkIntent({
        runner: db,
        token: presentedIntent.token,
        binding: presentedIntent.binding,
        providerId,
        now,
      })
    : undefined;
  const linkIntent: LinkIntentFact = consumed?.fact ?? { kind: "none" };

  const accountRow = await findExternalAccount({
    db,
    providerId,
    accountId,
    previousAccountIds,
    now,
  });

  let emailMatch: { userId: string; invitedPending: boolean } | undefined;
  if (!accountRow && linkIntent.kind === "none") {
    const [match] = await db
      .select({ id: schema.user.id, invitedPending: schema.user.invitedPending })
      .from(schema.user)
      .where(sql`lower(${schema.user.email}) = ${email.trim().toLowerCase()}`)
      .limit(1);
    emailMatch = match
      ? { userId: match.id, invitedPending: match.invitedPending }
      : undefined;
  }

  const decision: ExternalLoginDecision = decideExternalLogin({
    accountOwnerUserId: accountRow?.userId,
    linkIntent,
    emailMatch,
  });

  if (decision.kind === "create" && !createIfMissing) {
    return { kind: "no-account" };
  }
  const outcome = await executeDecision({
    db,
    decision,
    providerId,
    accountId: accountRow?.accountId ?? accountId,
    email,
    name,
    password,
    issuer,
    isRegistrationAllowed,
    now,
  });
  if (outcome.kind === "signed-in") {
    await refreshEmailVerified({
      runner: db,
      userId: outcome.userId,
      assertedEmail: email,
      emailIsPlaceholder,
      now,
    });
  }
  return outcome;
}

async function executeDecision({
  db,
  decision,
  providerId,
  accountId,
  email,
  name,
  password,
  issuer,
  isRegistrationAllowed,
  now,
}: {
  db: Db;
  decision: ExternalLoginDecision;
  providerId: string;
  accountId: string;
  email: string;
  name: string;
  password: string | undefined;
  issuer: string | undefined;
  isRegistrationAllowed: () => Promise<boolean>;
  now: Date;
}): Promise<ExternalLoginOutcome> {
  switch (decision.kind) {
    case "existing-account": {
      return {
        kind: "signed-in",
        userId: decision.userId,
        accountId,
        created: false,
        linked: false,
        revokedSessionIds: [],
      };
    }
    case "refuse": {
      return { kind: "refused", reason: decision.reason };
    }
    case "request-link": {
      const request = await upsertLinkRequest({
        runner: db,
        providerId,
        accountId,
        assertedEmail: email,
        assertedName: name,
        targetUserId: decision.targetUserId,
        now,
      });
      const flow =
        request.status === "pending"
          ? await createLinkFlow({ runner: db, requestId: request.id, now })
          : undefined;
      return {
        kind: "link-request",
        requestId: request.id,
        status: request.status,
        linkFlowToken: flow?.token,
      };
    }
    case "link": {
      const userId = decision.userId;
      // A Connect from a session of an account still on its administrator-set
      // password is a bootstrap action: refused (createLinkIntent refuses it
      // up front; this covers an intent minted before that rule).
      if (
        decision.reason === "intent" &&
        (await hasAdminSetPassword({ runner: db, userId }))
      ) {
        return { kind: "refused", reason: "intent-invalid" };
      }
      const revokedSessionIds = await db.transaction(async (tx) => {
        await tx.insert(schema.account).values({
          id: crypto.randomUUID(),
          issuer: issuer ?? null,
          accountId,
          providerId,
          userId,
          password: password ?? null,
          createdAt: now,
          updatedAt: now,
        });
        if (decision.reason === "invited") {
          // One external identity per invite: the next unknown identity
          // asserting this email gets a link request again.
          await clearInvitedPending({ runner: tx, userId });
        }
        await recordIdentityAudit({
          runner: tx,
          actorId: decision.reason === "intent" ? userId : "system",
          action:
            decision.reason === "intent"
              ? "sign-in-method-connected"
              : "linked-invited-user",
          targetUserId: userId,
          details: { providerId, accountId, assertedEmail: email },
          now,
        });
        // An invite's auto-link: the account is now the real person's, so
        // nothing done through an administrator-set password may outlive
        // that. (An intent link is the account's own action: never a
        // takeover; it is refused above in the bootstrap state.)
        if (decision.reason === "intent") return [];
        const takeover = await takeOverBootstrapAccount({
          runner: tx,
          userId,
          reason: "external-identity-linked",
          keepAccount: { providerId, accountId },
          now,
        });
        return takeover.revokedSessionIds;
      });
      return {
        kind: "signed-in",
        userId,
        accountId,
        created: false,
        linked: true,
        revokedSessionIds,
      };
    }
    case "create": {
      if (!(await isRegistrationAllowed())) {
        return { kind: "registration-disabled" };
      }
      const userId = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(schema.user).values({
          id: userId,
          email,
          name,
          // Set by refreshEmailVerified right after (asserted == stored).
          emailVerified: false,
          createdAt: now,
          updatedAt: now,
        });
        await tx.insert(schema.account).values({
          id: crypto.randomUUID(),
          issuer: issuer ?? null,
          accountId,
          providerId,
          userId,
          password: password ?? null,
          createdAt: now,
          updatedAt: now,
        });
      });
      return {
        kind: "signed-in",
        userId,
        accountId,
        created: true,
        linked: false,
        revokedSessionIds: [],
      };
    }
  }
}

/**
 * Mark the stored email verified when this sign-in's IdP asserted exactly it.
 * Never clears the flag (a different asserted address simply proves nothing).
 */
export async function refreshEmailVerified({
  runner,
  userId,
  assertedEmail,
  emailIsPlaceholder,
  now = new Date(),
}: {
  runner: Runner;
  userId: string;
  assertedEmail: string;
  emailIsPlaceholder: boolean;
  now?: Date;
}): Promise<boolean> {
  const [row] = await runner
    .select({ email: schema.user.email, emailVerified: schema.user.emailVerified })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);
  if (!row || row.emailVerified) return false;
  if (
    !shouldMarkEmailVerified({
      assertedEmail,
      storedEmail: row.email,
      emailIsPlaceholder,
    })
  ) {
    return false;
  }
  await runner
    .update(schema.user)
    .set({ emailVerified: true, updatedAt: now })
    .where(eq(schema.user.id, userId));
  return true;
}
