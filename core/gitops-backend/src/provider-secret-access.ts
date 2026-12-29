import { configValidationError } from "@checkstack/backend-api";
import type { GitOpsProviderType } from "@checkstack/gitops-backend-api";
import type { StoredProviderConfig } from "@checkstack/gitops-common";
import {
  authorizeStoredSecretUse,
  secretUseHint,
  withStoredSecrets,
  type SecretReferencePrincipal,
} from "@checkstack/secrets-common";
import { publicProviderConfig, storedSecretFields } from "./provider-config";

/** A provider as it is stored, with its secret fields still encrypted. */
interface StoredProvider {
  target: string;
  baseUrl: string | null;
  authToken: string | null;
  /** The type-specific config at the type's current version. */
  config: unknown;
}

const SCOPE = "config";

/**
 * The secret fields somebody has to enter again to save this provider change: a
 * stored token is not sent to a server it was not entered for, unless the
 * caller may use stored secrets. Which fields decide the server is declared by
 * the type's form (`destination`).
 *
 * Pinned per kind of caller by `provider-secret-access.test.ts`.
 */
export function secretsToReenter({
  principal,
  type,
  stored,
  incoming,
  value,
}: {
  principal: SecretReferencePrincipal | undefined;
  type: Pick<GitOpsProviderType, "configForm">;
  stored: StoredProvider;
  /** The config as the caller sent it: an omitted secret keeps the stored one. */
  incoming: Record<string, unknown>;
  /** The parsed shared fields of `incoming`. */
  value: Pick<StoredProviderConfig, "target" | "baseUrl">;
}): string[] {
  const extras = publicProviderConfig({ type, config: stored.config });
  const verdict = authorizeStoredSecretUse({
    principal,
    // The provider rule does not include using secrets, and the token is never
    // shown to anyone who holds it.
    holdsGlobalManage: false,
    scopes: [
      {
        path: SCOPE,
        schema: type.configForm.schema,
        stored: withStoredSecrets({
          values: { ...extras, target: stored.target, baseUrl: stored.baseUrl ?? undefined },
          storedSecretFields: [
            ...(stored.authToken ? ["authToken"] : []),
            ...storedSecretFields({ type, config: stored.config }),
          ],
        }),
        incoming: { ...incoming, target: value.target, baseUrl: value.baseUrl },
      },
    ],
  });
  return verdict.allowed
    ? []
    : verdict.secretFields.map((path) => path.slice(SCOPE.length + 1));
}

/** Refuse an update that would send a stored secret to another server. */
export function assertProviderSecretUse({
  what,
  ...change
}: Parameters<typeof secretsToReenter>[0] & {
  /** Names the config in the error, e.g. "GitHub provider config". */
  what: string;
}): void {
  const fields = secretsToReenter(change);
  if (fields.length === 0) return;
  throw configValidationError({
    what,
    issues: fields.map((field) => ({
      path: [field],
      message: `Enter this again or clear it. A saved secret is not sent to a new address. ${secretUseHint({ orElse: "or to make the change for you" })}`,
    })),
  });
}
