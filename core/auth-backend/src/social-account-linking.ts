import { eq } from "drizzle-orm";
import { APIError, getOAuthState } from "better-auth/api";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  ACCOUNT_NOT_LINKED_CODE,
  authRoutes,
  isPasswordAccountProvider,
  BOOTSTRAP_CONNECT_REFUSED_CODE,
  BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
  LINK_REQUEST_PENDING_CODE,
  LINK_REQUEST_PENDING_MESSAGE,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import * as schema from "./schema";
import { decideSocialAccountCreate } from "./external-login";
import {
  clearInvitedPending,
  createLinkFlow,
  recordIdentityAudit,
  takeOverBootstrapAccount,
  upsertLinkRequest,
} from "./account-linking-store";
import {
  isSecureBaseUrl,
  linkFlowCookieHeader,
  linkPendingLocation,
} from "@checkstack/auth-backend-api";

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
 *
 * Every other refusal carries a body `code`, so the callback maps it to the
 * auth error page (`/auth/error?error=<code>`) the frontend reads, never a raw
 * 403 JSON body. In particular a Connect from a session of an account still on
 * its administrator-set password is refused with
 * {@link BOOTSTRAP_CONNECT_REFUSED_CODE}.
 */

type Db = SafeDatabase<typeof schema>;

/** Body code of a refused password for somebody who signs in through a provider. */
export const PASSWORD_NOT_ALLOWED_CODE = "PASSWORD_NOT_ALLOWED";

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
  mayAddPassword,
  onSessionsRevoked,
}: {
  db: Db;
  logger: Logger;
  /** Public base URL of the instance (the waiting page and cookie `Secure`). */
  baseUrl: string | undefined;
  /** Reads `link.userId` from the current callback's OAuth state (injectable for tests). */
  readLinkUserId?: () => Promise<string | undefined>;
  /** Whether an existing user without a password may add one (read live). */
  mayAddPassword: () => Promise<boolean>;
  /** Marks ended sessions revoked in the shared auth cache. */
  onSessionsRevoked: (sessionIds: readonly string[]) => Promise<void>;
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
          adminSetPassword: schema.user.adminSetPassword,
        })
        .from(schema.user)
        .where(eq(schema.user.id, account.userId))
        .limit(1);
      const createdHere =
        !!context &&
        (createdInRequest.get(context)?.has(account.userId) ?? false);
      // A password for somebody who signs in through a provider keeps working
      // after the provider removes them, so the administrator decides it.
      if (
        isPasswordAccountProvider({ providerId: account.providerId }) &&
        !createdHere
      ) {
        if (!(await mayAddPassword())) {
          throw new APIError("FORBIDDEN", {
            code: PASSWORD_NOT_ALLOWED_CODE,
            message:
              "You sign in through a provider. Ask an administrator if you need a password.",
          });
        }
        await recordIdentityAudit({
          runner: db,
          actorId: account.userId,
          action: "password-added",
          targetUserId: account.userId,
          details: {},
        });
        return;
      }
      const linkIntentUserId = await readLinkUserId();
      const decision = decideSocialAccountCreate({
        isPasswordAccount: isPasswordAccountProvider({
          providerId: account.providerId,
        }),
        userCreatedInThisRequest: createdHere,
        linkIntentUserId,
        accountUserId: account.userId,
        targetInvitedPending: target?.invitedPending ?? false,
      });
      if (decision === "allow") {
        if (!target || isPasswordAccountProvider({ providerId: account.providerId })) {
          return;
        }
        // A Connect (`linkSocial`) from a session of an account still on its
        // administrator-set password may be whoever knew that password: it
        // cannot attach an identity that would survive the takeover.
        if (
          target.adminSetPassword &&
          !target.invitedPending &&
          linkIntentUserId === account.userId
        ) {
          throw bootstrapConnectRefusedRedirect({ baseUrl });
        }
        if (target.invitedPending) {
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
          // The invited person's identity now owns the account: nothing done
          // through an administrator-set password may outlive that.
          const takeover = await db.transaction((tx) =>
            takeOverBootstrapAccount({
              runner: tx,
              userId: account.userId,
              reason: "external-identity-linked",
              keepAccount: {
                providerId: account.providerId,
                accountId: account.accountId,
              },
            }),
          );
          await onSessionsRevoked(takeover.revokedSessionIds);
        }
        return;
      }
      if (!target) {
        // Defensive: the decision is request-link but the account's user row
        // is gone. Carry better-auth's own refusal code so the callback maps
        // it to the error page instead of a raw 403 JSON body.
        throw new APIError("FORBIDDEN", {
          code: ACCOUNT_NOT_LINKED_CODE,
          message: "User not found",
        });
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

/**
 * The bootstrap-Connect refusal as the redirect it must be.
 *
 * Unlike the sign-in callback, better-auth's explicit-link callback
 * (`linkOAuthAccount`) does NOT map a thrown `APIError`'s body `code` to an
 * error redirect: it re-throws the error and the browser gets the raw response
 * (a 403 JSON body). So the refusal is shaped as the redirect itself, exactly
 * like {@link linkPendingRedirect}: an `APIError("FOUND")` whose `Location`
 * header sends the browser to the auth error page with the code the frontend
 * maps to a readable message. No body, so nothing re-maps it.
 */
export function bootstrapConnectRefusedRedirect({
  baseUrl,
}: {
  baseUrl: string | undefined;
}): APIError {
  const params = new URLSearchParams({
    error: BOOTSTRAP_CONNECT_REFUSED_CODE,
    error_description: BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
  });
  const location = `${baseUrl ?? ""}${resolveRoute(authRoutes.routes.error)}?${params}`;
  return new APIError("FOUND", undefined, new Headers({ location }));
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
