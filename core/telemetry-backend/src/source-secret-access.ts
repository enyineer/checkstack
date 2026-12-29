import { ORPCError } from "@orpc/server";
import type { z } from "zod";
import { isRuleGranted } from "@checkstack/common";
import type { AuthUser } from "@checkstack/backend-api";
import {
  authorizeSecretReferences,
  authorizeStoredSecretUse,
  withStoredSecrets,
} from "@checkstack/secrets-common";
import { telemetryAccess } from "@checkstack/telemetry-common";

/**
 * Who may save or test a source that makes Checkstack send a secret.
 *
 * A source decides where its credentials go, and neither a team grant nor
 * `telemetry.source.operate` includes using secrets. So naming a secret
 * (`${{ secrets.NAME }}`), or using the stored one at another address, needs the
 * GLOBAL source manage rule or `secrets.secret-reference.operate`. Everybody
 * else enters the value again.
 *
 * Handler-enforced (no instanceAccess mode can express it); pinned per kind of
 * caller by `source-secret-access.test.ts` and surfaced through `accessNote`.
 */

/** The saved config as the check reads it: never with a decrypted value. */
export interface StoredSourceConfig {
  /** The config without its stored secrets; a `${{ secrets.NAME }}` stays. */
  values: Record<string, unknown>;
  /** The fields that hold a stored value. */
  storedSecretFields: readonly string[];
}

/** Does the caller hold the GLOBAL source manage rule? A team grant is not one. */
function holdsGlobalSourceManage(user: AuthUser | undefined): boolean {
  if (user?.type === "service") return true;
  return isRuleGranted({
    granted: user?.accessRules ?? [],
    rule: telemetryAccess.manage.qualifiedId,
  });
}

/** Refuse a save or a test the caller may not make with the secrets in it. */
export function assertSourceSecretUse({
  user,
  schema,
  stored,
  incoming,
}: {
  user: AuthUser | undefined;
  schema: z.ZodType;
  /** Undefined for a new source. */
  stored: StoredSourceConfig | undefined;
  /** As sent: a blank or missing secret keeps the stored one. */
  incoming: Record<string, unknown>;
}): void {
  const holdsGlobalManage = holdsGlobalSourceManage(user);
  const references = authorizeSecretReferences({
    principal: user,
    holdsGlobalManage,
    previous: stored?.values,
    next: incoming,
  });
  if (!references.allowed) {
    throw new ORPCError("FORBIDDEN", { message: references.message });
  }
  const use = authorizeStoredSecretUse({
    principal: user,
    holdsGlobalManage,
    scopes: [
      {
        path: "config",
        schema,
        stored: stored && withStoredSecrets(stored),
        incoming,
      },
    ],
  });
  if (use.allowed) return;
  throw new ORPCError("FORBIDDEN", {
    message: use.message,
    data: {
      secretFields: use.secretFields,
      destinationFields: use.destinationFields,
    },
  });
}
