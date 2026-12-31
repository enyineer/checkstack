import type { AuthOAuthDefinition } from "./strategy";

/**
 * `@checkstack/auth-backend-api/host`: shared only between the auth platform and
 * the sign-in methods that ship with it. It carries no stability promise, and a
 * plugin has no use for it: `scripts/auth-strategy-contract.test.ts` lists who
 * may import it. Describe any other provider with `protocol: "generic"`.
 */

/** Registered, so a second installed copy of this package agrees on it. */
const BUILT_IN_PROVIDER = Symbol.for("checkstack.auth.built-in-provider");

interface BuiltInOAuthDefinition extends AuthOAuthDefinition {
  readonly [BUILT_IN_PROVIDER]: true;
}

/**
 * The `oauth` definition of a method whose provider the sign-in library ships
 * under the strategy's own id. Only a method with one of the persisted built-in
 * ids can use it: every other id is qualified by its plugin and names no
 * built-in provider. The strategy's config is the provider's options.
 */
export function builtInOAuthProvider(): AuthOAuthDefinition {
  const definition: BuiltInOAuthDefinition = {
    protocol: "generic",
    describe: () => {
      throw new Error("The sign-in library describes this provider itself.");
    },
    [BUILT_IN_PROVIDER]: true,
  };
  return definition;
}

/** Whether a method uses {@link builtInOAuthProvider}. */
export function isBuiltInOAuthProvider({
  definition,
}: {
  definition: AuthOAuthDefinition;
}): boolean {
  return BUILT_IN_PROVIDER in definition;
}
