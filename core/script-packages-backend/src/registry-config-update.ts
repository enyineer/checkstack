import { z } from "zod";
import { ORPCError } from "@orpc/server";
import {
  configString,
  secret,
  SECRET_CLEAR_SENTINEL,
} from "@checkstack/common";
import {
  findStoredSecretRedirects,
  withStoredSecrets,
} from "@checkstack/secrets-common";
import {
  registryAddress,
  type SetRegistryConfigInputSchema,
} from "@checkstack/script-packages-common";
import type { RegistryTokenStore } from "./registry-token";
import type { StoredScopedRegistry } from "./schema";

type RegistryConfigInput = z.infer<typeof SetRegistryConfigInputSchema>;

interface StoredRegistry {
  registryUrl: string;
  authSecretRef: string | null;
  scopedRegistries: StoredScopedRegistry[];
}

/** Exported for the audit that every schema with a secret passes. */
export const RegistryAccessSchema = z.object({
  registryUrl: configString({ "x-destination": true }),
  authToken: secret().optional(),
});

/** Whether a stored token would be used at an address it was not entered for. */
const isRedirected = ({
  storedUrl,
  url,
  authToken,
}: {
  storedUrl: string;
  url: string;
  /** `undefined` keeps the stored token; "" clears it. */
  authToken: string | undefined;
}): boolean =>
  findStoredSecretRedirects({
    scopes: [
      {
        path: "registry",
        schema: RegistryAccessSchema,
        stored: withStoredSecrets({
          values: { registryUrl: registryAddress(storedUrl) },
          storedSecretFields: ["authToken"],
        }),
        incoming: {
          registryUrl: registryAddress(url),
          authToken: authToken === "" ? SECRET_CLEAR_SENTINEL : authToken,
        },
      },
    ],
  }).length > 0;

/**
 * The registries whose stored token would be sent to another address than the one
 * it was entered for. The caller refuses the change until the token is entered
 * again or cleared.
 */
export function redirectedRegistryTokens({
  stored,
  input,
}: {
  stored: StoredRegistry;
  input: RegistryConfigInput;
}): string[] {
  const redirected: string[] = [];
  if (
    stored.authSecretRef &&
    input.registryUrl !== undefined &&
    isRedirected({
      storedUrl: stored.registryUrl,
      url: input.registryUrl,
      authToken: input.authToken,
    })
  ) {
    redirected.push("the npm registry");
  }
  for (const scoped of input.scopedRegistries ?? []) {
    const known = stored.scopedRegistries.find(
      ({ scope }) => scope === scoped.scope,
    );
    if (
      known?.authSecretRef &&
      isRedirected({
        storedUrl: known.registryUrl,
        url: scoped.registryUrl,
        authToken: scoped.authToken,
      })
    ) {
      redirected.push(scoped.scope);
    }
  }
  return redirected;
}

/** Store the tokens of a registry change and return the row to save. */
export async function applyRegistryConfig({
  stored,
  input,
  registryToken,
}: {
  stored: StoredRegistry;
  input: RegistryConfigInput;
  registryToken: RegistryTokenStore;
}): Promise<{
  registryUrl?: string;
  scopedRegistries?: StoredScopedRegistry[];
  ignoreScripts?: boolean;
  authSecretRef?: string | null;
}> {
  const redirected = redirectedRegistryTokens({ stored, input });
  if (redirected.length > 0) {
    throw new ORPCError("BAD_REQUEST", {
      message: `Enter the access token of ${redirected.join(" and ")} again, or clear it. A saved token is not sent to a new address.`,
    });
  }

  /** `undefined` leaves the existing token; "" clears it. */
  const saveToken = async ({
    token,
    scope,
  }: {
    token: string;
    scope?: string;
  }): Promise<string | null> => {
    if (token.length > 0) return registryToken.store({ token, scope });
    await registryToken.clear({ scope });
    return null;
  };

  let scopedRegistries: StoredScopedRegistry[] | undefined;
  if (input.scopedRegistries) {
    scopedRegistries = [];
    for (const { scope, registryUrl, authToken } of input.scopedRegistries) {
      const kept = stored.scopedRegistries.find((s) => s.scope === scope);
      const authSecretRef =
        authToken === undefined
          ? kept?.authSecretRef
          : await saveToken({ token: authToken, scope });
      scopedRegistries.push({
        scope,
        registryUrl,
        ...(authSecretRef ? { authSecretRef } : {}),
      });
    }
    const scopes = new Set(input.scopedRegistries.map(({ scope }) => scope));
    for (const { scope, authSecretRef } of stored.scopedRegistries) {
      if (authSecretRef && !scopes.has(scope)) {
        await registryToken.clear({ scope });
      }
    }
  }

  return {
    registryUrl: input.registryUrl,
    scopedRegistries,
    ignoreScripts: input.ignoreScripts,
    ...(input.authToken === undefined
      ? {}
      : { authSecretRef: await saveToken({ token: input.authToken }) }),
  };
}
