import { ORPCError } from "@orpc/server";
import {
  configValidationError,
  resolveCallerReadScope,
  visitConfigSecrets,
  type RpcContext,
} from "@checkstack/backend-api";
import {
  filterIdsByReadScope,
  UNRESTRICTED_READ_SCOPE,
  type ReadScope,
} from "@checkstack/common";
import {
  authorizeSecretReferences,
  authorizeStoredSecretUse,
  collectSecretNames,
  findAddedSecretReferences,
  secretsAccess,
  secretUseHint,
  type SecretReferencePrincipal,
} from "@checkstack/secrets-common";
import type { z } from "zod";

/**
 * Who may save or test connection settings (a storage, a phone provider, a
 * speech server) that make Checkstack send a secret.
 *
 * The settings decide where the secrets go, and the rule that lets a caller
 * change them does not include using secrets. So naming a secret, or using a
 * saved one at another address, needs `secrets.secret-reference.operate`.
 * Without it the caller enters the value again.
 */

/** The settings before and after a save or a test. */
export interface SettingsChange {
  schema: z.ZodType;
  /** The saved settings, decrypted. Undefined when nothing was saved yet. */
  stored: Record<string, unknown> | undefined;
  /** The settings as the caller sent them: a blank secret keeps the saved one. */
  incoming: Record<string, unknown>;
}

/**
 * Rejects when the caller may not make this change. A store runs it on the very
 * saved settings the input is completed with, so a save in between cannot slip
 * past. Every call on behalf of a person passes one.
 */
export type AuthorizeSettings = (change: SettingsChange) => Promise<void>;

export type SettingsSecretVerdict =
  | { allowed: true }
  | { allowed: false; reason: "forbidden" | "unreadable"; message: string }
  /** Saved secrets the caller has to enter again (or clear). */
  | { allowed: false; reason: "reenter"; fields: string[] };

const SCOPE = "settings";

/** Hides typed values, so typing the same one again never counts as keeping it. */
const withoutTypedSecrets = ({
  schema,
  stored,
}: Pick<SettingsChange, "schema" | "stored">): Promise<unknown> =>
  visitConfigSecrets({
    schema,
    data: stored,
    visit: async ({ value }) =>
      collectSecretNames({ value }).length > 0 ? value : "\u0000stored",
  });

/** The decision, pinned per kind of caller by the tests of its users. */
export async function decideSettingsSecretUse({
  principal,
  secretReadScope,
  schema,
  stored,
  incoming,
}: SettingsChange & {
  principal: SecretReferencePrincipal | undefined;
  /** The secrets the caller may read. */
  secretReadScope: ReadScope;
}): Promise<SettingsSecretVerdict> {
  const references = authorizeSecretReferences({
    principal,
    holdsGlobalManage: false,
    previous: stored,
    next: incoming,
  });
  if (!references.allowed) {
    return {
      allowed: false,
      reason: "forbidden",
      message: references.message,
    };
  }
  const added = findAddedSecretReferences({ previous: stored, next: incoming });
  const readable = new Set(
    filterIdsByReadScope({ scope: secretReadScope, ids: added }),
  );
  const unreadable = added.find((name) => !readable.has(name));
  if (unreadable !== undefined) {
    return {
      allowed: false,
      reason: "unreadable",
      message: `You cannot use the secret "${unreadable}": it is not one you may read.`,
    };
  }
  const use = authorizeStoredSecretUse({
    principal,
    holdsGlobalManage: false,
    scopes: [
      {
        path: SCOPE,
        schema,
        stored: await withoutTypedSecrets({ schema, stored }),
        incoming,
      },
    ],
  });
  if (use.allowed) return { allowed: true };
  return {
    allowed: false,
    reason: "reenter",
    fields: use.secretFields.map((path) => path.slice(SCOPE.length + 1)),
  };
}

/** Refuse a save or a test the caller may not make with the secrets in it. */
export async function assertSettingsSecretUse({
  context,
  what,
  ...change
}: SettingsChange & {
  context: Pick<RpcContext, "auth" | "user">;
  /** Names the settings in the error, e.g. "S3 settings". */
  what: string;
}): Promise<void> {
  const added = findAddedSecretReferences({
    previous: change.stored,
    next: change.incoming,
  });
  const verdict = await decideSettingsSecretUse({
    ...change,
    principal: context.user,
    secretReadScope:
      added.length === 0
        ? UNRESTRICTED_READ_SCOPE
        : await resolveCallerReadScope({
            context,
            rule: secretsAccess.secret.read,
          }),
  });
  if (verdict.allowed) return;
  if (verdict.reason === "reenter") {
    throw configValidationError({
      what,
      issues: verdict.fields.map((field) => ({
        path: field.split(/[.[\]]+/).filter(Boolean),
        message: `Enter this again or clear it. A saved secret is not sent to a new address or used in another field. ${secretUseHint({ orElse: "or to make the change for you" })}`,
      })),
    });
  }
  throw new ORPCError("FORBIDDEN", { message: verdict.message });
}
