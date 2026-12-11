import { and, eq } from "drizzle-orm";
import {
  formatVerificationCode,
  type SafeDatabase,
  type VerificationConfirmResult,
  type VerificationService,
} from "@checkstack/backend-api";
import {
  authRoutes,
  describeAssertedIdentity,
  isPlaceholderEmail,
  LINK_CODE_PURPOSE,
  LINK_CODE_TTL_MS,
  LINK_FLOW_COOKIE,
  LINK_FLOW_TTL_MS,
  LINK_REQUEST_PENDING_CODE,
  LinkRequestStatusSchema,
  type ConfirmLinkCodeResult,
  type MyLinkRequest,
  type PendingLink,
  type SendLinkCodeResult,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import * as schema from "./schema";
import {
  hashLinkIntentToken,
  recordIdentityAudit,
  takeOverBootstrapAccount,
} from "./account-linking-store";
import type {
  LinkCodeChannelRegistry,
  LinkCodeMessage,
} from "./link-code-channels";

/**
 * Account linking case (d): the owner of the existing account approves a link
 * request themselves with a 6-digit code.
 *
 * - The external sign-in that became a link request leaves an HttpOnly cookie
 *   on the browser that made it (a "link flow"). Only that browser can ask for
 *   a code and enter one; nothing in the RPC input names a request or a user.
 * - The code is issued by `coreServices.verification` (purpose
 *   `auth.link-identity`, subject = the request id) bound to the EXISTING user
 *   and delivered only to a channel that account confirmed before: its stored
 *   email when verified and not a placeholder, or a linked chat account. An
 *   address the new sign-in asserted never receives anything.
 * - A correct code links the identity, marks the request approved by `owner`,
 *   audits it and signs the browser in. The owner can instead answer
 *   "This wasn't me", which denies the request and records the report. The
 *   waiting browser polls `getPending` and then reads `denied: true`.
 *
 * All state is in shared Postgres (flows, requests, audit) or the platform
 * verification service, so every pod gives the same answer.
 */

type Db = SafeDatabase<typeof schema>;

/** `decidedBy` of a request its owner approved with a code. */
export const LINK_DECIDED_BY_OWNER = "owner";

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** The stored address when the account proved it; never a placeholder. */
export function verifiedEmailOf({
  email,
  emailVerified,
}: {
  email: string;
  emailVerified: boolean;
}): string | undefined {
  if (!emailVerified) return undefined;
  if (isPlaceholderEmail({ email })) return undefined;
  const trimmed = email.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** `Set-Cookie` value carrying the link-flow token (HttpOnly, auth API only). */
export function linkFlowCookieHeader({
  token,
  secure,
  maxAgeSeconds = Math.floor(LINK_FLOW_TTL_MS / 1000),
}: {
  token: string;
  secure: boolean;
  maxAgeSeconds?: number;
}): string {
  return [
    `${LINK_FLOW_COOKIE}=${token}`,
    "Path=/api/auth",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** `Set-Cookie` value that removes the link-flow cookie. */
export function clearLinkFlowCookieHeader({ secure }: { secure: boolean }): string {
  return linkFlowCookieHeader({ token: "", secure, maxAgeSeconds: 0 });
}

/** The link-flow token from a `Cookie` request header, if present. */
export function readLinkFlowToken({
  cookieHeader,
}: {
  cookieHeader: string | null | undefined;
}): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== LINK_FLOW_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    // Tokens are base64url; anything else is not ours.
    if (/^[\w-]{20,200}$/.test(value)) return value;
  }
  return undefined;
}

/** Whether cookies must carry `Secure` (the instance is served over https). */
export function isSecureBaseUrl({ baseUrl }: { baseUrl: string | undefined }): boolean {
  return (baseUrl ?? "").toLowerCase().startsWith("https://");
}

/** Where the browser of a pending sign-in lands (the waiting page). */
export function linkPendingLocation({ baseUrl }: { baseUrl: string | undefined }): string {
  const params = new URLSearchParams({ error: LINK_REQUEST_PENDING_CODE });
  return `${baseUrl ?? ""}${resolveRoute(authRoutes.routes.error)}?${params}`;
}

/**
 * The response an external sign-in strategy (SAML, LDAP, custom) answers with
 * when `upsertExternalUser` returns `link-pending`: redirect to the waiting
 * page and hand the browser its link-flow cookie. Never log the token.
 */
export function linkPendingResponse({
  linkFlowToken,
  baseUrl = process.env.BASE_URL,
}: {
  linkFlowToken: string;
  baseUrl?: string;
}): Response {
  const headers = new Headers({ Location: linkPendingLocation({ baseUrl }) });
  headers.append(
    "Set-Cookie",
    linkFlowCookieHeader({
      token: linkFlowToken,
      secure: isSecureBaseUrl({ baseUrl }),
    }),
  );
  return new Response(undefined, { status: 302, headers });
}

/**
 * The message the owner receives. It names the requester precisely (method and
 * asserted identity), carries the code, says not to share it and offers
 * "This wasn't me".
 */
export function buildLinkCodeMessage({
  providerName,
  assertedIdentity,
  code,
  ttlMs,
  notMeUrl,
}: {
  providerName: string;
  assertedIdentity: string;
  code: string;
  ttlMs: number;
  notMeUrl: string;
}): LinkCodeMessage {
  const minutes = Math.round(ttlMs / 60_000);
  return {
    title: "Someone wants to connect a sign-in to your Checkstack account",
    body: [
      `Someone signing in with ${providerName} as ${assertedIdentity} wants to connect to your Checkstack account.`,
      `If that is you, enter this code on the sign-in page: **${formatVerificationCode({ code })}**. It expires in ${minutes} minutes.`,
      "Do not share this code with anyone. Nobody from Checkstack or your administrators will ever ask for it. Whoever enters it can sign in to your account with that sign-in.",
      'If this wasn\'t you, choose "This wasn\'t me" to block the request.',
    ].join("\n\n"),
    action: { label: "This wasn't me", url: notMeUrl },
  };
}

/** Map the verification result of a confirm to what the waiting page shows. */
export function mapLinkCodeConfirm({
  result,
  requestId,
}: {
  result: VerificationConfirmResult;
  requestId: string;
}): { ok: true } | Extract<ConfirmLinkCodeResult, { ok: false }> {
  if (result.ok) {
    // Defence in depth: the challenge proves THIS request, nothing else.
    return result.subject === requestId
      ? { ok: true }
      : { ok: false, reason: "no-code" };
  }
  switch (result.reason) {
    case "wrong": {
      return { ok: false, reason: "wrong", attemptsLeft: result.attemptsLeft };
    }
    case "expired": {
      return { ok: false, reason: "expired" };
    }
    case "locked": {
      return { ok: false, reason: "locked" };
    }
    // `not-yours` cannot happen (we bind the target user) and `not-found` is
    // a used, replaced or unknown code: either way no open code.
    case "not-yours":
    case "not-found": {
      return { ok: false, reason: "no-code" };
    }
  }
}

/** Whether the owner's approval may write the link now. */
export function decideOwnerApproval({
  status,
  expiresAt,
  accountOwnerUserId,
  targetUserId,
  now,
}: {
  status: string;
  expiresAt: Date;
  accountOwnerUserId: string | undefined;
  targetUserId: string;
  now: Date;
}): "link" | "already-linked" | "not-pending" | "identity-owned-by-other-user" {
  if (status !== "pending") return "not-pending";
  if (expiresAt.getTime() <= now.getTime()) return "not-pending";
  if (accountOwnerUserId === undefined) return "link";
  return accountOwnerUserId === targetUserId
    ? "already-linked"
    : "identity-owned-by-other-user";
}

// ---------------------------------------------------------------------------
// Flow store
// ---------------------------------------------------------------------------

interface LoadedFlow {
  tokenHash: string;
  challengeId: string | null;
  channelId: string | null;
  request: typeof schema.accountLinkRequest.$inferSelect;
}

/**
 * What the browser holding a link flow is told about its request:
 * - `live`: the flow and its request are still open (codes can be sent).
 * - `denied`: the request was denied ("This wasn't me" or an administrator)
 *   while this browser's flow was still valid, so the waiting page stops
 *   waiting and says so.
 * - `none`: no flow, an expired flow or request, or an approved request.
 */
export function linkFlowState({
  flowExpiresAt,
  requestStatus,
  requestExpiresAt,
  now,
}: {
  flowExpiresAt: Date;
  requestStatus: string;
  requestExpiresAt: Date;
  now: Date;
}): "live" | "denied" | "none" {
  if (flowExpiresAt.getTime() <= now.getTime()) return "none";
  if (requestStatus === "denied") return "denied";
  if (requestStatus !== "pending") return "none";
  if (requestExpiresAt.getTime() <= now.getTime()) return "none";
  return "live";
}

/** The flow of this browser with its state, or `undefined` without one. */
async function loadFlow({
  db,
  token,
  now,
}: {
  db: Db;
  token: string | undefined;
  now: Date;
}): Promise<
  { state: "live" | "denied" | "none"; flow: LoadedFlow } | undefined
> {
  if (!token) return undefined;
  const [row] = await db
    .select({
      flow: schema.accountLinkFlow,
      request: schema.accountLinkRequest,
    })
    .from(schema.accountLinkFlow)
    .innerJoin(
      schema.accountLinkRequest,
      eq(schema.accountLinkRequest.id, schema.accountLinkFlow.requestId),
    )
    .where(eq(schema.accountLinkFlow.tokenHash, await hashLinkIntentToken(token)))
    .limit(1);
  if (!row) return undefined;
  return {
    state: linkFlowState({
      flowExpiresAt: row.flow.expiresAt,
      requestStatus: row.request.status,
      requestExpiresAt: row.request.expiresAt,
      now,
    }),
    flow: {
      tokenHash: row.flow.tokenHash,
      challengeId: row.flow.challengeId,
      channelId: row.flow.channelId,
      request: row.request,
    },
  };
}

/** A live flow of a still-pending, unexpired request, or `undefined`. */
async function loadLiveFlow({
  db,
  token,
  now,
}: {
  db: Db;
  token: string | undefined;
  now: Date;
}): Promise<LoadedFlow | undefined> {
  const loaded = await loadFlow({ db, token, now });
  return loaded?.state === "live" ? loaded.flow : undefined;
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export interface LinkByCodeService {
  getPending(args: { token: string | undefined }): Promise<PendingLink>;
  sendCode(args: {
    token: string | undefined;
    channelId: string;
  }): Promise<SendLinkCodeResult>;
  /** On `ok`, `userId` is the account to sign the browser in as. */
  confirm(args: {
    token: string | undefined;
    code: string;
  }): Promise<
    | { ok: true; userId: string }
    | Extract<ConfirmLinkCodeResult, { ok: false }>
  >;
  getMyRequest(args: {
    userId: string;
    requestId: string;
  }): Promise<MyLinkRequest | undefined>;
  reportNotMe(args: {
    userId: string;
    requestId: string;
  }): Promise<"denied" | "already-denied" | "not-pending" | "not-found">;
}

function identityOf(request: LoadedFlow["request"]): string {
  return describeAssertedIdentity({
    accountId: request.accountId,
    assertedName: request.assertedName,
    assertedEmail: request.assertedEmail,
  });
}

/**
 * PURE: the code channels acceptable for a target. For an account still on its
 * administrator-set password only email (its verified address) counts: its
 * chat accounts may have been linked by whoever knew that password. Pinned by
 * `link-by-code.test.ts`.
 */
export function bootstrapSafeChannels<T extends { kind: string }>({
  channels,
  adminSetPassword,
}: {
  channels: readonly T[];
  adminSetPassword: boolean;
}): T[] {
  return adminSetPassword
    ? channels.filter((c) => c.kind === "email")
    : [...channels];
}

export function createLinkByCodeService({
  db,
  verification,
  channels,
  providerName,
  baseUrl,
  onSessionsRevoked,
  now = () => new Date(),
}: {
  db: Db;
  verification: VerificationService;
  channels: LinkCodeChannelRegistry;
  /** Display name of a sign-in method ("SAML SSO"); falls back to its id. */
  providerName: (providerId: string) => string;
  baseUrl: string | undefined;
  /**
   * Browser sessions ended because the approval took over an account still on
   * its administrator-set password; marks them revoked in the shared cache.
   */
  onSessionsRevoked: (sessionIds: string[]) => Promise<void>;
  now?: () => Date;
}): LinkByCodeService {
  const targetOf = async (userId: string) => {
    const [row] = await db
      .select({
        email: schema.user.email,
        emailVerified: schema.user.emailVerified,
        adminSetPassword: schema.user.adminSetPassword,
      })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1);
    return row
      ? {
          verifiedEmail: verifiedEmailOf(row),
          adminSetPassword: row.adminSetPassword,
        }
      : undefined;
  };

  /**
   * The channels a code may go to. An account still on its administrator-set
   * password may have had its chat accounts linked by whoever knew that
   * password, so only its verified email (vouched by the administrator or an
   * identity provider) can prove the real person there.
   */
  const channelsFor = async ({
    userId,
    target,
  }: {
    userId: string;
    target: { verifiedEmail: string | undefined; adminSetPassword: boolean };
  }) => {
    const listed = await channels.listChannels({
      userId,
      verifiedEmail: target.verifiedEmail,
    });
    return bootstrapSafeChannels({
      channels: listed,
      adminSetPassword: target.adminSetPassword,
    });
  };

  return {
    async getPending({ token }) {
      const at = now();
      const loaded = await loadFlow({ db, token, now: at });
      if (loaded?.state === "denied") return { status: "none", denied: true };
      if (loaded?.state !== "live") return { status: "none" };
      const flow = loaded.flow;
      const target = await targetOf(flow.request.targetUserId);
      if (!target) return { status: "none" };
      const offered = await channelsFor({
        userId: flow.request.targetUserId,
        target,
      });
      let codeSent: { channelId: string; expiresAt: Date } | null = null;
      if (flow.challengeId && flow.channelId) {
        const info = await verification.inspect({
          userId: flow.request.targetUserId,
          purpose: LINK_CODE_PURPOSE,
          challengeId: flow.challengeId,
        });
        if (info?.status === "pending") {
          codeSent = { channelId: flow.channelId, expiresAt: info.expiresAt };
        }
      }
      return {
        status: "pending",
        providerName: providerName(flow.request.providerId),
        assertedIdentity: identityOf(flow.request),
        channels: offered,
        codeSent,
      };
    },

    async sendCode({ token, channelId }) {
      const at = now();
      const flow = await loadLiveFlow({ db, token, now: at });
      if (!flow) return { ok: false, reason: "no-pending-link" };
      const request = flow.request;
      const target = await targetOf(request.targetUserId);
      if (!target) return { ok: false, reason: "no-pending-link" };
      const offered = await channelsFor({ userId: request.targetUserId, target });
      if (!offered.some((c) => c.id === channelId)) {
        return { ok: false, reason: "unknown-channel" };
      }
      const method = providerName(request.providerId);
      const issued = await verification.issue({
        userId: request.targetUserId,
        purpose: LINK_CODE_PURPOSE,
        subject: request.id,
        requester: {
          name: `${method} sign-in as ${request.accountId}`.slice(0, 200),
          email: request.assertedEmail.slice(0, 320),
        },
        action: "connect their sign-in to your Checkstack account",
        context: { requestId: request.id, providerId: request.providerId },
        ttlMs: LINK_CODE_TTL_MS,
      });
      if (!issued.ok) {
        return {
          ok: false,
          reason: "rate-limited",
          retryAfterMs: issued.retryAfterMs,
        };
      }
      const delivered = await channels.deliver({
        userId: request.targetUserId,
        verifiedEmail: target.verifiedEmail,
        channelId,
        message: buildLinkCodeMessage({
          providerName: method,
          assertedIdentity: identityOf(request),
          code: issued.code,
          ttlMs: LINK_CODE_TTL_MS,
          notMeUrl: `${baseUrl ?? ""}${resolveRoute(
            authRoutes.routes.linkRequestNotMe,
            { requestId: request.id },
          )}`,
        }),
      });
      if (!delivered.ok) {
        return delivered.error === "unknown-channel"
          ? { ok: false, reason: "unknown-channel" }
          : { ok: false, reason: "delivery-failed" };
      }
      await db
        .update(schema.accountLinkFlow)
        .set({ challengeId: issued.challengeId, channelId })
        .where(eq(schema.accountLinkFlow.tokenHash, flow.tokenHash));
      return { ok: true, expiresAt: issued.expiresAt };
    },

    async confirm({ token, code }) {
      const at = now();
      const flow = await loadLiveFlow({ db, token, now: at });
      if (!flow) return { ok: false, reason: "no-pending-link" };
      if (!flow.challengeId) return { ok: false, reason: "no-code" };
      const request = flow.request;
      // The code must have gone to a channel that is still acceptable now
      // (a chat channel never proves the real person of a bootstrap account).
      const target = await targetOf(request.targetUserId);
      if (!target) return { ok: false, reason: "no-pending-link" };
      const acceptable = await channelsFor({
        userId: request.targetUserId,
        target,
      });
      if (!acceptable.some((c) => c.id === flow.channelId)) {
        return { ok: false, reason: "no-code" };
      }
      const verdict = mapLinkCodeConfirm({
        result: await verification.confirm({
          userId: request.targetUserId,
          purpose: LINK_CODE_PURPOSE,
          challengeId: flow.challengeId,
          code,
        }),
        requestId: request.id,
      });
      if (!verdict.ok) return verdict;

      const revokedSessionIds: string[] = [];
      const outcome = await db.transaction(async (tx) => {
        const [locked] = await tx
          .select()
          .from(schema.accountLinkRequest)
          .where(eq(schema.accountLinkRequest.id, request.id))
          .for("update")
          .limit(1);
        if (!locked) return "not-pending" as const;
        const [owner] = await tx
          .select({ userId: schema.account.userId })
          .from(schema.account)
          .where(
            and(
              eq(schema.account.providerId, locked.providerId),
              eq(schema.account.accountId, locked.accountId),
            ),
          )
          .limit(1);
        const decision = decideOwnerApproval({
          status: locked.status,
          expiresAt: locked.expiresAt,
          accountOwnerUserId: owner?.userId,
          targetUserId: locked.targetUserId,
          now: at,
        });
        if (decision === "not-pending" || decision === "identity-owned-by-other-user") {
          return decision;
        }
        if (decision === "link") {
          await tx.insert(schema.account).values({
            id: crypto.randomUUID(),
            accountId: locked.accountId,
            providerId: locked.providerId,
            userId: locked.targetUserId,
            createdAt: at,
            updatedAt: at,
          });
        }
        // The real person proved a channel the account had before: an
        // account still on its administrator-set password is theirs now.
        const takeover = await takeOverBootstrapAccount({
          runner: tx,
          userId: locked.targetUserId,
          reason: "external-identity-linked",
          keepAccount: {
            providerId: locked.providerId,
            accountId: locked.accountId,
          },
          now: at,
        });
        revokedSessionIds.push(...takeover.revokedSessionIds);
        await tx
          .update(schema.accountLinkRequest)
          .set({
            status: "approved",
            decidedAt: at,
            decidedBy: LINK_DECIDED_BY_OWNER,
            updatedAt: at,
          })
          .where(eq(schema.accountLinkRequest.id, locked.id));
        // Every browser flow of this request ends here (single use).
        await tx
          .delete(schema.accountLinkFlow)
          .where(eq(schema.accountLinkFlow.requestId, locked.id));
        await recordIdentityAudit({
          runner: tx,
          actorId: locked.targetUserId,
          action: "link-request-approved-by-owner",
          targetUserId: locked.targetUserId,
          details: {
            requestId: locked.id,
            providerId: locked.providerId,
            accountId: locked.accountId,
            assertedEmail: locked.assertedEmail,
            channelId: flow.channelId,
          },
          now: at,
        });
        return "linked" as const;
      });
      if (outcome === "not-pending") return { ok: false, reason: "no-pending-link" };
      if (outcome === "identity-owned-by-other-user") {
        return { ok: false, reason: "identity-owned-by-other-user" };
      }
      if (revokedSessionIds.length > 0) await onSessionsRevoked(revokedSessionIds);
      return { ok: true, userId: request.targetUserId };
    },

    async getMyRequest({ userId, requestId }) {
      const [row] = await db
        .select()
        .from(schema.accountLinkRequest)
        .where(
          and(
            eq(schema.accountLinkRequest.id, requestId),
            eq(schema.accountLinkRequest.targetUserId, userId),
          ),
        )
        .limit(1);
      if (!row) return;
      return {
        id: row.id,
        providerName: providerName(row.providerId),
        assertedIdentity: identityOf(row),
        status: LinkRequestStatusSchema.parse(row.status),
        createdAt: row.createdAt,
        expired: row.status === "pending" && row.expiresAt.getTime() <= now().getTime(),
      };
    },

    async reportNotMe({ userId, requestId }) {
      const at = now();
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(schema.accountLinkRequest)
          .where(
            and(
              eq(schema.accountLinkRequest.id, requestId),
              eq(schema.accountLinkRequest.targetUserId, userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!row) return "not-found" as const;
        if (row.status === "denied") return "already-denied" as const;
        if (row.status !== "pending") return "not-pending" as const;
        await tx
          .update(schema.accountLinkRequest)
          .set({ status: "denied", decidedAt: at, decidedBy: userId, updatedAt: at })
          .where(eq(schema.accountLinkRequest.id, row.id));
        // Keep the browser flows (they expire on their own) so the waiting
        // page of the browser that made the sign-in learns the request was
        // denied; drop their open code so nothing can be confirmed with it.
        await tx
          .update(schema.accountLinkFlow)
          .set({ challengeId: null, channelId: null })
          .where(eq(schema.accountLinkFlow.requestId, row.id));
        await recordIdentityAudit({
          runner: tx,
          actorId: userId,
          action: "link-request-reported-not-me",
          targetUserId: userId,
          details: {
            requestId: row.id,
            providerId: row.providerId,
            accountId: row.accountId,
            assertedEmail: row.assertedEmail,
          },
          now: at,
        });
        return "denied" as const;
      });
    },
  };
}
