import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  isPlaceholderEmail,
  type AccountLinkRequest,
  type IdentityAuditAction,
  type IdentityAuditEvent,
  type LinkRequestStatus,
  LinkRequestStatusSchema,
  IdentityAuditActionSchema,
  LINK_FLOW_TTL_MS,
} from "@checkstack/auth-common";
import * as schema from "./schema";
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
type Runner = Pick<Db, "select" | "insert" | "update" | "delete">;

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

/**
 * Consume an intent exactly once (delete-returning, so two pods racing on the
 * same token cannot both use it). Valid only for the provider it was minted
 * for, before its expiry, while the minting session is still alive.
 */
export async function consumeLinkIntent({
  runner,
  token,
  providerId,
  now = new Date(),
}: {
  runner: Runner;
  token: string;
  providerId: string;
  now?: Date;
}): Promise<LinkIntentFact> {
  const [row] = await runner
    .delete(schema.accountLinkIntent)
    .where(
      eq(schema.accountLinkIntent.tokenHash, await hashLinkIntentToken(token)),
    )
    .returning();
  if (!row) return { kind: "invalid" };
  if (row.providerId !== providerId) return { kind: "invalid" };
  if (row.expiresAt.getTime() <= now.getTime()) return { kind: "invalid" };
  if (row.sessionId) {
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
    if (!session) return { kind: "invalid" };
  }
  return { kind: "valid", userId: row.userId };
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
  now = new Date(),
}: {
  db: Db;
  status: LinkRequestStatus | undefined;
  limit: number;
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
    .where(status ? eq(schema.accountLinkRequest.status, status) : undefined)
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
  | "identity-owned-by-other-user";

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
  now = new Date(),
}: {
  db: Db;
  ids: readonly string[];
  decision: "approve" | "deny";
  actorId: string;
  now?: Date;
}): Promise<Array<{ id: string; outcome: LinkRequestDecisionOutcome }>> {
  const results: Array<{ id: string; outcome: LinkRequestDecisionOutcome }> =
    [];
  for (const id of ids) {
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
  | "not-found";

/** Admin "Mark email verified" (single and bulk), audited per user. */
export async function markEmailsVerified({
  db,
  userIds,
  actorId,
  now = new Date(),
}: {
  db: Db;
  userIds: readonly string[];
  actorId: string;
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
      else if (isPlaceholderEmail({ email: row.email })) {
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
// External sign-in (LDAP, SAML, custom strategies)
// ---------------------------------------------------------------------------

export type ExternalLoginOutcome =
  | { kind: "signed-in"; userId: string; created: boolean; linked: boolean }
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
  | { kind: "registration-disabled" };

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
  linkIntentToken,
  emailIsPlaceholder,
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
  linkIntentToken: string | undefined;
  emailIsPlaceholder: boolean;
  isRegistrationAllowed: () => Promise<boolean>;
  now?: Date;
}): Promise<ExternalLoginOutcome> {
  const linkIntent: LinkIntentFact = linkIntentToken
    ? await consumeLinkIntent({ runner: db, token: linkIntentToken, providerId, now })
    : { kind: "none" };

  const [accountRow] = await db
    .select({ userId: schema.account.userId })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.providerId, providerId),
        eq(schema.account.accountId, accountId),
      ),
    )
    .limit(1);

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

  const outcome = await executeDecision({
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
        created: false,
        linked: false,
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
      await db.transaction(async (tx) => {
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
      });
      return { kind: "signed-in", userId, created: false, linked: true };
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
      return { kind: "signed-in", userId, created: true, linked: false };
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
