import { extractErrorMessage } from "@checkstack/common";
import { sameRegistryOrigin } from "@checkstack/script-packages-common";
import type { NpmrcInput } from "./npmrc";
import type { StoredScopedRegistry } from "./schema";
import type { Logger } from "@checkstack/common";
import type { RegistryTokenStore } from "./registry-token";

/**
 * The registry request shape shared by the install path (resolver / npmrc
 * renderer) and the live registry-client (search / version lookup): the
 * configured registry URL, scoped-registry overrides, and the resolved
 * plaintext auth token (undefined for an anonymous registry).
 *
 * The token is NEVER returned to the client; it only ever flows into a
 * server-side `.npmrc` (install) or an `Authorization` header (live lookup).
 */
export type RegistryRequestConfig = NpmrcInput;

/**
 * Resolve the registry + auth token exactly the way the install path does:
 * read the registry config, look up the stored secret ref, then resolve the
 * plaintext token (platform marker or legacy inline ciphertext) via the
 * token store. A failure to resolve the token is logged and treated as
 * anonymous (the registry may still allow public reads) rather than throwing.
 *
 * A scoped registry uses its own token. Without one it gets the main token only
 * when it is on the same host: a token is never sent to a host it was not
 * entered for.
 *
 * Factored out of the inline install wiring so the RPC handlers and the
 * installer share one source of truth for "how do we talk to the registry".
 */
export async function resolveRegistryRequestConfig({
  registry,
  registryToken,
  logger,
}: {
  registry: {
    get(): Promise<{ registryUrl: string }>;
    authSecretRef(): Promise<string | null>;
    scopedRegistries(): Promise<StoredScopedRegistry[]>;
  };
  registryToken: RegistryTokenStore;
  logger: Logger;
}): Promise<RegistryRequestConfig> {
  const resolveToken = async (
    ref: string | null | undefined,
  ): Promise<string | undefined> => {
    if (!ref) return;
    try {
      return await registryToken.resolve(ref);
    } catch (error) {
      logger.error(
        `Failed to resolve registry auth token: ${extractErrorMessage(error)}`,
      );
      return;
    }
  };
  const { registryUrl } = await registry.get();
  const authToken = await resolveToken(await registry.authSecretRef());
  const scopedRegistries: RegistryRequestConfig["scopedRegistries"] = [];
  for (const scoped of await registry.scopedRegistries()) {
    const shared = sameRegistryOrigin(scoped.registryUrl, registryUrl)
      ? authToken
      : undefined;
    scopedRegistries.push({
      scope: scoped.scope,
      registryUrl: scoped.registryUrl,
      authToken: scoped.authSecretRef
        ? await resolveToken(scoped.authSecretRef)
        : shared,
    });
  }
  return { registryUrl, authToken, scopedRegistries };
}
