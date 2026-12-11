import { eq } from "drizzle-orm";
import { APIError, getOAuthState, getSessionFromCtx } from "better-auth/api";
import type { SafeDatabase, Logger } from "@checkstack/backend-api";
import {
  LINK_REQUEST_PENDING_CODE,
  LINK_REQUEST_PENDING_MESSAGE,
} from "@checkstack/auth-common";
import * as schema from "./schema";
import { decideSocialAccountCreate } from "./external-login";
import {
  clearInvitedPending,
  createLinkFlow,
  deleteOtherSessions,
  recordIdentityAudit,
  removeAdminSetPassword,
  upsertLinkRequest,
} from "./account-linking-store";
import {
  isSecureBaseUrl,
  linkFlowCookieHeader,
  linkPendingLocation,
} from "./link-by-code";

/**
 * better-auth side of account linking (GitHub and any other social provider).
 *
 * better-auth's OAuth callback implicitly links an unknown identity to the
 * existing user with the same email. We keep its implicit linking switched on
 * (so the flow reaches us) but decide every account insert ourselves in
 * `databaseHooks.account.create.before` (verified against better-auth 1.7.29:
 * `handleOAuthUserInfo` -> `internalAdapter.linkAccount` -> `createWithHooks`,
 * and a thrown `APIError` with a `code` is turned into an error redirect by
 * the callback route). The hook tells the cases apart with:
 *
 * - a sign-up: `user.create.before` of the SAME request recorded the user id;
 * - an explicit Connect (`linkSocial`): the server-side, signed OAuth state of
 *   this callback carries `link.userId`;
 * - an admin invite: `user.invited_pending`.
 *
 * Anything else is an implicit email match: the insert is aborted, a link
 * request is written, and the user lands on the "waiting for approval" page.
 * For a pending request the abort is a redirect that also hands the browser
 * its link-flow cookie (a thrown `APIError("FOUND")` without a body `code`
 * passes the callback's error mapping untouched and becomes the response,
 * headers included), so the owner of the existing account can approve with a
 * code (see link-by-code.ts).
 */

type Db = SafeDatabase<typeof schema>;

/** The parts of better-auth's hook arguments we read. */
interface AccountDraft {
  providerId: string;
  accountId: string;
  userId: string;
}
interface UserDraft {
  id?: string;
  email: string;
}

export interface SocialLinkingHooks {
  /** Wrap better-auth's `user.create.before` (after any registration refusal). */
  onUserCreate(params: {
    user: UserDraft;
    context: object | null | undefined;
  }): { id: string };
  /** better-auth `account.create.before`. Throws to abort. */
  onAccountCreate(params: {
    account: AccountDraft;
    context: object | null | undefined;
  }): Promise<void>;
  /** better-auth `session.create.after`. */
  onSessionCreated(params: { userId: string }): Promise<void>;
}

export function createSocialLinkingHooks({
  db,
  logger,
  baseUrl,
  readLinkUserId = readOAuthLinkUserId,
  readCurrentSessionId = readContextSessionId,
  onSessionsRevoked = async () => {},
}: {
  db: Db;
  logger: Logger;
  /** Public base URL of the instance (the waiting page and cookie `Secure`). */
  baseUrl: string | undefined;
  /** Reads `link.userId` from the current callback's OAuth state (injectable for tests). */
  readLinkUserId?: () => Promise<string | undefined>;
  /** The browser session of the current request, if any (injectable for tests). */
  readCurrentSessionId?: (
    context: object | null | undefined,
  ) => Promise<string | undefined>;
  /** Marks ended sessions revoked in the shared auth cache. */
  onSessionsRevoked?: (sessionIds: readonly string[]) => Promise<void>;
}): SocialLinkingHooks {
  // Users created by better-auth, per request (keyed by the endpoint context
  // object, which is the same object for every hook of one request). A WeakMap
  // so a finished request leaves nothing behind. Request-scoped, never shared
  // state, so it is correct on any number of pods.
  const createdInRequest = new WeakMap<object, Set<string>>();

  return {
    onUserCreate({ user, context }) {
      const id = user.id ?? crypto.randomUUID();
      if (context) {
        const set = createdInRequest.get(context) ?? new Set<string>();
        set.add(id);
        createdInRequest.set(context, set);
      }
      return { id };
    },

    async onAccountCreate({ account, context }) {
      const [target] = await db
        .select({
          id: schema.user.id,
          email: schema.user.email,
          name: schema.user.name,
          invitedPending: schema.user.invitedPending,
        })
        .from(schema.user)
        .where(eq(schema.user.id, account.userId))
        .limit(1);
      const decision = decideSocialAccountCreate({
        providerId: account.providerId,
        userCreatedInThisRequest:
          !!context &&
          (createdInRequest.get(context)?.has(account.userId) ?? false),
        linkIntentUserId: await readLinkUserId(),
        accountUserId: account.userId,
        targetInvitedPending: target?.invitedPending ?? false,
      });
      if (decision === "allow") {
        if (target?.invitedPending && account.providerId !== "credential") {
          await clearInvitedPending({ runner: db, userId: account.userId });
          await recordIdentityAudit({
            runner: db,
            actorId: "system",
            action: "linked-invited-user",
            targetUserId: account.userId,
            details: {
              providerId: account.providerId,
              accountId: account.accountId,
            },
          });
        }
        // An external identity now belongs to this user: a password an
        // administrator chose for them must not outlive that. The browser
        // that connected keeps its session.
        if (target && account.providerId !== "credential") {
          const removed = await removeAdminSetPassword({
            runner: db,
            userId: account.userId,
            reason: "external-identity-linked",
          });
          if (removed) {
            const revoked = await deleteOtherSessions({
              runner: db,
              userId: account.userId,
              exceptSessionId: await readCurrentSessionId(context),
            });
            await onSessionsRevoked(revoked);
          }
        }
        return;
      }
      if (!target) {
        throw new APIError("FORBIDDEN", { message: "User not found" });
      }
      // The asserted email is the one better-auth matched the user on.
      const request = await upsertLinkRequest({
        runner: db,
        providerId: account.providerId,
        accountId: account.accountId,
        assertedEmail: target.email,
        assertedName: undefined,
        targetUserId: target.id,
      });
      logger.warn(
        `Refused implicit ${account.providerId} account link to an existing user; link request ${request.id} (${request.status}).`,
      );
      if (request.status === "pending") {
        const flow = await createLinkFlow({ runner: db, requestId: request.id });
        throw linkPendingRedirect({ token: flow.token, baseUrl });
      }
      throw new APIError("FORBIDDEN", {
        code: LINK_REQUEST_PENDING_CODE,
        message: LINK_REQUEST_PENDING_MESSAGE,
      });
    },

    async onSessionCreated({ userId }) {
      await clearInvitedPending({ runner: db, userId });
    },
  };
}

/**
 * The waiting-page redirect with the link-flow cookie, as an `APIError` the
 * better-auth callback turns into the response. No body: a body `code` would
 * make the callback re-map it to a plain error redirect without our headers.
 */
export function linkPendingRedirect({
  token,
  baseUrl,
}: {
  token: string;
  baseUrl: string | undefined;
}): APIError {
  const headers = new Headers({ location: linkPendingLocation({ baseUrl }) });
  headers.append(
    "set-cookie",
    linkFlowCookieHeader({ token, secure: isSecureBaseUrl({ baseUrl }) }),
  );
  return new APIError("FOUND", undefined, headers);
}

/** Whether a hook context is a better-auth endpoint context. */
function isEndpointContext(
  context: object | null | undefined,
): context is Parameters<typeof getSessionFromCtx>[0] {
  return !!context && "context" in context;
}

/** The browser session the current better-auth request carries, if any. */
async function readContextSessionId(
  context: object | null | undefined,
): Promise<string | undefined> {
  if (!isEndpointContext(context)) return undefined;
  try {
    const current = await getSessionFromCtx(context);
    return current?.session.id;
  } catch {
    return undefined;
  }
}

/** `link.userId` of the OAuth state of the current callback, if any. */
async function readOAuthLinkUserId(): Promise<string | undefined> {
  try {
    const state = await getOAuthState();
    const link: unknown = state?.link;
    if (
      link &&
      typeof link === "object" &&
      "userId" in link &&
      typeof link.userId === "string"
    ) {
      return link.userId;
    }
  } catch {
    // Outside an OAuth request (no request state): not an explicit link.
  }
  return undefined;
}
