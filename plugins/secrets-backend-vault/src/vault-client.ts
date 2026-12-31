import { z } from "zod";
import { trimTrailingSlashes } from "@checkstack/common";
import type { VaultAuthMethod } from "./vault-config-form";

/**
 * Minimal, fully-typed HTTP client for HashiCorp Vault. Covers exactly what
 * this backend needs: login (token / AppRole / OIDC-JWT) and KV v2 read.
 * No external dependency — Vault's HTTP API is small and stable here, and a
 * hand-rolled client keeps the types tight (no `any`) and the surface
 * auditable (we never log tokens or values).
 *
 * `fetch` is injectable so tests run against a faithful fake with no live
 * Vault.
 */

export type FetchLike = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}>;

export interface VaultClientConfig {
  address: string;
  mount: string;
  authMethod: VaultAuthMethod;
  /** AppRole role_id or OIDC/JWT Vault role. */
  role?: string;
  /** Auth mount path (defaults: approle -> "approle", oidc -> "jwt"). */
  authMount?: string;
  namespace?: string;
  /** token / secret_id / OIDC JWT. */
  credential?: string;
}

/** A logged-in Vault session: client token + when it expires (epoch ms). */
export interface VaultSession {
  clientToken: string;
  /** Absolute expiry (epoch ms). Derived from the login lease TTL. */
  expiresAtMs: number;
}

/** How long Vault may take for one request, its answer included. */
export const VAULT_REQUEST_TIMEOUT_MS = 10_000;

/** Vault answered, but not with a success. */
export class VaultStatusError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "VaultStatusError";
  }
}

/** A 404 that says "nothing is stored here", unlike the one of a wrong mount. */
export class VaultNotFoundError extends VaultStatusError {
  constructor(path: string) {
    super(`Vault secret not found at ${path}`, 404);
    this.name = "VaultNotFoundError";
  }
}

/** Vault did not answer in time, so the next request would most likely wait too. */
export class VaultTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Vault did not answer within ${timeoutMs / 1000} seconds.`);
    this.name = "VaultTimeoutError";
  }
}

// ─── Vault response schemas (validate the bits we read) ────────────────────

const loginResponseSchema = z.object({
  auth: z.object({
    client_token: z.string(),
    lease_duration: z.number().nonnegative(),
  }),
});

const kvV2ReadSchema = z.object({
  data: z.object({
    data: z.record(z.string(), z.unknown()),
  }),
});

const kvV2ListSchema = z.object({
  data: z.object({ keys: z.array(z.string()) }),
});

/**
 * The 404 body that means "nothing stored here": no errors, or the metadata of
 * a deleted version. A wrong mount, or a proxy in front of Vault, answers
 * something else, which is a failure.
 */
const nothingHereSchema = z.union([
  z.object({ errors: z.array(z.unknown()).length(0) }),
  z.object({ data: z.object({ data: z.null() }) }),
]);

function defaultAuthMount(method: VaultAuthMethod): string {
  switch (method) {
    case "approle": {
      return "approle";
    }
    case "oidc": {
      return "jwt";
    }
    case "token": {
      return "token";
    }
  }
}

/** Cap a session's lifetime even when Vault returns a very long TTL. */
const MAX_SESSION_MS = 60 * 60 * 1000; // 1h
/** Renew slightly before expiry to avoid using a token that just lapsed. */
const SESSION_SKEW_MS = 10_000;

/** Lease-based session expiry: honor Vault's lease_duration but cap it. */
function expiryFromLease(leaseDuration: number): number {
  return (
    Date.now() +
    Math.min(
      leaseDuration > 0 ? leaseDuration * 1000 : MAX_SESSION_MS,
      MAX_SESSION_MS,
    ) -
    SESSION_SKEW_MS
  );
}

export interface VaultClient {
  /** Authenticate and return a session (token + expiry). Throws on failure. */
  login(): Promise<VaultSession>;
  /**
   * Read a KV v2 secret's data object at `path` using `clientToken`.
   * Returns the raw `data.data` map; the caller picks the key. Throws a
   * {@link VaultNotFoundError} when nothing is there.
   */
  readKvV2(input: {
    clientToken: string;
    path: string;
    signal?: AbortSignal;
  }): Promise<Record<string, unknown>>;
  /**
   * The names directly inside a KV v2 folder (a nested folder ends in `/`).
   * Empty when the folder does not exist.
   */
  listKvV2(input: {
    clientToken: string;
    folder: string;
    signal?: AbortSignal;
  }): Promise<string[]>;
}

export function createVaultClient({
  config,
  fetchImpl,
  timeoutMs = VAULT_REQUEST_TIMEOUT_MS,
}: {
  config: VaultClientConfig;
  fetchImpl: FetchLike;
  timeoutMs?: number;
}): VaultClient {
  const base = trimTrailingSlashes(config.address);

  /**
   * One request, bounded in time from connect to the last byte of the body.
   * `failure` is what an unsuccessful answer means; the status is appended.
   */
  const request = async ({
    path,
    token,
    body,
    failure,
    signal,
  }: {
    path: string;
    token?: string;
    body?: Record<string, unknown>;
    failure: string;
    signal?: AbortSignal;
  }): Promise<unknown> => {
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const res = await fetchImpl(`${base}/v1/${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(config.namespace ? { "X-Vault-Namespace": config.namespace } : {}),
          ...(token ? { "X-Vault-Token": token } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      });
      if (res.ok) return await res.json();
      if (
        res.status === 404 &&
        nothingHereSchema.safeParse(await res.json().catch(() => {})).success
      ) {
        throw new VaultNotFoundError(path);
      }
      throw new VaultStatusError(`${failure} with status ${res.status}`, res.status);
    } catch (error) {
      if (timeout.aborted && !(error instanceof VaultStatusError)) {
        throw new VaultTimeoutError(timeoutMs);
      }
      throw error;
    }
  };

  /** Exchange a credential for a client token at the auth mount. */
  const exchange = async (
    body: Record<string, unknown>,
  ): Promise<VaultSession> => {
    const mount = config.authMount ?? defaultAuthMount(config.authMethod);
    const path = `auth/${mount}/login`;
    const parsed = loginResponseSchema.parse(
      await request({ path, body, failure: `Vault request to ${path} failed` }),
    );
    return {
      clientToken: parsed.auth.client_token,
      expiresAtMs: expiryFromLease(parsed.auth.lease_duration),
    };
  };

  return {
    async login(): Promise<VaultSession> {
      const { credential, role } = config;
      switch (config.authMethod) {
        case "token": {
          if (!credential) {
            throw new Error("Vault token auth requires a token credential.");
          }
          // Validate the token via self-lookup so a bad token fails clearly.
          await request({
            path: "auth/token/lookup-self",
            token: credential,
            failure: "Vault token lookup failed",
          });
          return {
            clientToken: credential,
            // Static token: cap the cache window; Vault manages real expiry.
            expiresAtMs: Date.now() + MAX_SESSION_MS - SESSION_SKEW_MS,
          };
        }
        case "approle": {
          if (!role || !credential) {
            throw new Error(
              "Vault AppRole auth requires a role_id (role) and secret_id (credential).",
            );
          }
          return exchange({ role_id: role, secret_id: credential });
        }
        case "oidc": {
          if (!role || !credential) {
            throw new Error(
              "Vault OIDC/JWT auth requires a role and a JWT credential.",
            );
          }
          return exchange({ role, jwt: credential });
        }
      }
    },

    async readKvV2({ clientToken, path, signal }) {
      // KV v2 reads live under <mount>/data/<path>.
      const body = await request({
        path: `${config.mount}/data/${path}`,
        token: clientToken,
        failure: `Vault KV read at ${path} failed`,
        signal,
      });
      return kvV2ReadSchema.parse(body).data.data;
    },

    async listKvV2({ clientToken, folder, signal }) {
      try {
        const body = await request({
          path: `${config.mount}/metadata/${folder}?list=true`,
          token: clientToken,
          failure: `Listing the secrets in ${config.mount}/${folder} failed`,
          signal,
        });
        return kvV2ListSchema.parse(body).data.keys;
      } catch (error) {
        if (error instanceof VaultNotFoundError) return [];
        throw error;
      }
    },
  };
}
