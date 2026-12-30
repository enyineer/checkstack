import { z } from "zod";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";
import { eq } from "drizzle-orm";
import type { ScopedQueryRunner } from "@checkstack/backend-api";
import * as schema from "./schema";

/**
 * A disabled account, in one place. Every way of acting as a user is listed
 * here and refused through `isUserDisabled`:
 *
 * - anything that becomes a principal (session, API token, OAuth access token,
 *   a service asking for a user's permissions) is built by `readEnrichedUser`,
 *   which builds none for a disabled user;
 * - a new session, whatever the sign-in method, passes better-auth's session
 *   hook (`assertAccountEnabled`);
 * - better-auth's own OAuth answers and endpoints pass the plugin below.
 *
 * Nothing is deleted except sessions, so enabling the account again restores
 * its tokens and connected apps.
 */
export const CREDENTIAL_KINDS = [
  "password",
  "external-directory",
  "social-oauth",
  "browser-session",
  "personal-access-token",
  "oauth-access-token",
  "oauth-authorization-code",
  "oauth-refresh-token",
  "oauth-userinfo",
  "oauth-introspection",
  "user-principal",
] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

export const DISABLED_ACCOUNT_MESSAGE = "This account is disabled. Ask an administrator.";

/** Read live from the database, so it holds on every pod at once. */
export async function isUserDisabled({
  runner,
  userId,
}: {
  runner: ScopedQueryRunner<typeof schema>;
  userId: string;
}): Promise<boolean> {
  const rows = await runner
    .select({ disabledAt: schema.user.disabledAt })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);
  return !!rows[0]?.disabledAt;
}

export async function assertAccountEnabled({
  runner,
  userId,
}: {
  runner: ScopedQueryRunner<typeof schema>;
  userId: string;
}): Promise<void> {
  if (await isUserDisabled({ runner, userId })) {
    throw new APIError("FORBIDDEN", {
      code: "ACCOUNT_DISABLED",
      message: DISABLED_ACCOUNT_MESSAGE,
    });
  }
}

const introspectionSchema = z.object({ active: z.literal(true), sub: z.string() });

/**
 * Closes better-auth's own endpoints: a browser still holding a cached session
 * cookie, and token introspection.
 */
export function createDisabledAccountPlugin({
  isDisabled,
}: {
  isDisabled: (userId: string) => Promise<boolean>;
}): BetterAuthPlugin {
  return {
    id: "checkstack-disabled-accounts",
    hooks: {
      before: [
        {
          // Signing out, or in as somebody else, always works.
          matcher: (ctx) => !/^\/(?:sign-|callback|oauth2\/callback)/.test(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            // HTTP requests only: the platform's own session lookup refuses a
            // disabled account when it builds the principal.
            if (!ctx.request || !ctx.headers?.get("cookie")) return;
            const session = await getSessionFromCtx(ctx);
            if (session && (await isDisabled(session.user.id))) {
              throw new APIError("UNAUTHORIZED", {
                code: "ACCOUNT_DISABLED",
                message: DISABLED_ACCOUNT_MESSAGE,
              });
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === "/oauth2/introspect",
          handler: createAuthMiddleware(async (ctx) => {
            const answer = introspectionSchema.safeParse(ctx.context.returned);
            if (answer.success && (await isDisabled(answer.data.sub))) {
              return ctx.json({ active: false });
            }
          }),
        },
      ],
    },
  };
}
