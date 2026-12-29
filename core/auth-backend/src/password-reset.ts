import { and, eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { InferClient, Logger } from "@checkstack/common";
import type { NotificationApi } from "@checkstack/notification-common";
import { extractErrorMessage } from "@checkstack/common";
import { revokeEveryCredentialOfUser } from "./account-sessions";
import type { AuthCache } from "./auth-cache";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/** Whether the user has a password in Checkstack. */
export async function hasPasswordAccount({
  db,
  userId,
}: {
  db: Pick<Db, "select">;
  userId: string;
}): Promise<boolean> {
  const rows = await db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.userId, userId),
        eq(schema.account.providerId, "credential"),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * The two password reset callbacks of better-auth.
 *
 * `sendResetPassword` never fails and never waits: the answer to the browser is
 * the same, and takes the same time, whether or not the address has an account
 * and whatever happens to the message.
 */
export function createPasswordReset({
  db,
  sendTransactional,
  baseUrl,
  logger,
  authCache,
  mayCreatePassword,
}: {
  db: Db;
  sendTransactional: InferClient<typeof NotificationApi>["sendTransactional"];
  baseUrl: string;
  logger: Pick<Logger, "debug" | "error">;
  authCache: Pick<AuthCache, "markSessionsRevoked">;
  /** Whether somebody who signs in through a provider may add a password (read live). */
  mayCreatePassword: () => Promise<boolean>;
}) {
  const send = async ({ userId, token }: { userId: string; token: string }) => {
    if (!(await hasPasswordAccount({ db, userId })) && !(await mayCreatePassword())) {
      logger.debug(
        `No password reset for user ${userId}: they sign in through a provider and may not add a password.`,
      );
      return;
    }
    await sendTransactional({
      userId,
      // The link takes over the account: it only goes where the person is known
      // to read, never to an address that was merely typed in.
      delivery: "account",
      notification: {
        title: "Password reset request",
        body: `You requested to reset your password. Click the button below to set a new password. This link will expire in 1 hour.\n\nIf you didn't request this, please ignore this message or contact support if you're concerned.`,
        action: {
          label: "Reset password",
          url: `${baseUrl}/auth/reset-password?token=${encodeURIComponent(token)}`,
        },
      },
    });
    logger.debug(`Password reset message sent to user: ${userId}`);
  };

  return {
    sendResetPassword: async ({
      user,
      token,
    }: {
      user: { id: string };
      token: string;
    }): Promise<void> => {
      void send({ userId: user.id, token }).catch((error: unknown) => {
        logger.error(
          `Could not send the password reset message to user ${user.id}: ${extractErrorMessage(error)}`,
        );
      });
    },

    /**
     * A reset is often the answer to a compromise, so nothing somebody else may
     * have created with the old password survives it: sessions, connected AI
     * tools and personal access tokens. better-auth itself only ends sessions.
     */
    onPasswordReset: async ({ user }: { user: { id: string } }): Promise<void> => {
      const revoked = await db.transaction((tx) =>
        revokeEveryCredentialOfUser({
          tx,
          userId: user.id,
          now: new Date(),
          keepOwnedOAuthClients: true,
        }),
      );
      await authCache.markSessionsRevoked(revoked.browserSessionIds);
    },
  };
}
