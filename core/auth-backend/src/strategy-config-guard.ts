import { isDeepStrictEqual } from "node:util";
import { ORPCError } from "@orpc/server";
import {
  mergeConfigSecrets,
  visitConfigSecrets,
  type AuthUser,
} from "@checkstack/backend-api";
import type { AuthStrategy } from "@checkstack/auth-backend-api";
import {
  collectSecretNames,
  findStoredSecretRedirects,
  formatStoredSecretRedirects,
} from "@checkstack/secrets-common";
import { isWildcardOrService } from "./delegation";

type GuardedStrategy = Pick<AuthStrategy<unknown>, "kind" | "config">;
type StoredConfig = Record<string, unknown> | undefined;

/**
 * Whether saving `incoming` changes anything. A form sends the whole
 * configuration with every save and leaves stored secrets blank, so an
 * unchanged one must not count as a change.
 */
export function changesStrategyConfig({
  strategy,
  stored,
  incoming,
}: {
  strategy: GuardedStrategy;
  stored: StoredConfig;
  incoming: Record<string, unknown>;
}): boolean {
  if (!stored) return true;
  const { schema } = strategy.config;
  const next = schema.safeParse(
    mergeConfigSecrets({ schema, incoming, stored }),
  );
  const before = schema.safeParse(stored);
  return !(
    next.success &&
    before.success &&
    isDeepStrictEqual(next.data, before.data)
  );
}

/**
 * Whoever changes how an external sign-in method works decides which server
 * vouches for people and which roles they get, so they could make themselves
 * (or sign in as) an administrator. That is more than a delegated sign-in
 * manager holds: only a `*` caller or a trusted service may do it. A delegate
 * can still switch a configured method on or off, test it, and change the
 * password method, which vouches for nobody. Pinned per caller by
 * `strategy-config-guard.test.ts`.
 */
export function assertMayConfigureStrategy({
  caller,
  strategy,
  stored,
  incoming,
}: {
  caller: AuthUser | undefined;
  strategy: GuardedStrategy;
  stored: StoredConfig;
  incoming: Record<string, unknown>;
}): void {
  if (strategy.kind !== "external" && strategy.kind !== "oauth") return;
  if (isWildcardOrService(caller)) return;
  if (!changesStrategyConfig({ strategy, stored, incoming })) return;
  throw new ORPCError("FORBIDDEN", {
    message:
      "Only an administrator can change the settings of this sign-in method, because they decide who gets in and with which roles. You can switch it on or off.",
  });
}

/** Stands in for a stored value, which the settings page never shows. */
const STORED_VALUE = "\u0000stored";

/**
 * A stored secret (the directory's bind password) is not sent to a server it
 * was not entered for: it has to be entered again, and the same value will do. This holds for administrators too: nobody can read a
 * stored secret, and a test or save an assistant runs for an administrator must
 * not be a way to read it.
 */
export async function assertSecretsStayWithDestination({
  strategy,
  stored,
  incoming,
}: {
  strategy: GuardedStrategy;
  stored: StoredConfig;
  incoming: Record<string, unknown>;
}): Promise<void> {
  const { schema } = strategy.config;
  const redirects = findStoredSecretRedirects({
    scopes: [
      {
        path: "config",
        schema,
        // `stored` is decrypted here. Without its values, somebody who types
        // the same password for a new server is not taken for keeping it. A
        // reference stays, because sending it back is keeping it.
        stored: await visitConfigSecrets({
          schema,
          data: stored,
          visit: async ({ value }) =>
            value.trim() === "" || collectSecretNames({ value }).length > 0
              ? value
              : STORED_VALUE,
        }),
        incoming,
      },
    ],
  });
  if (redirects.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message: formatStoredSecretRedirects({ redirects }),
  });
}
