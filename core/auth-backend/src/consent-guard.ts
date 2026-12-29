import { z } from "zod";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";
import { consentScopeProblem } from "@checkstack/auth-common";

const consentBodySchema = z.object({
  accept: z.boolean(),
  scope: z.string().optional(),
});

/**
 * Checks what an approval of an AI tool grants before better-auth stores it, so
 * a connection never gets more than the consent page told the person.
 */
export function createConsentGuardPlugin(): BetterAuthPlugin {
  return {
    id: "checkstack-consent-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/oauth2/consent",
          handler: createAuthMiddleware(async (ctx) => {
            const body = consentBodySchema.safeParse(ctx.body);
            // A malformed body is refused by the endpoint itself.
            if (!body.success || !body.data.accept) return;
            const problem = consentScopeProblem({ scope: body.data.scope });
            if (problem) {
              throw new APIError("BAD_REQUEST", {
                error: "invalid_scope",
                error_description: problem,
                message: problem,
              });
            }
          }),
        },
      ],
    },
  };
}

/**
 * better-auth endpoints that let ANY signed-in user add or change OAuth clients
 * and consents, whatever the administrator chose about apps adding themselves.
 * Checkstack uses none of them: clients come from `/oauth2/register`, which
 * follows that setting, and consents from the consent page.
 */
export const UNUSED_OAUTH_PATHS = [
  "/oauth2/create-client",
  "/oauth2/get-client",
  "/oauth2/get-clients",
  "/oauth2/update-client",
  "/oauth2/delete-client",
  "/oauth2/client/rotate-secret",
  "/oauth2/update-consent",
];
