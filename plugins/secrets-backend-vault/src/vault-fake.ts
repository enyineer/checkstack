import type { FetchLike } from "./vault-client";
import { trimTrailingSlashes } from "@checkstack/common";

/** Build a fake HTTP response in the {@link FetchLike} shape. */
function jsonResponse(status: number, body: unknown) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
}

/**
 * A faithful in-memory fake of the subset of Vault's HTTP API this backend
 * uses: token self-lookup, AppRole login, OIDC/JWT login, and KV v2 read.
 * Test-only helper (no live Vault). Records nothing sensitive beyond the
 * fixtures the test sets up.
 */
export interface VaultFakeOptions {
  address: string;
  mount?: string;
  /** Valid static token for token-auth self-lookup. */
  validToken?: string;
  /** AppRole credentials that succeed: role_id -> secret_id. */
  approle?: { roleId: string; secretId: string };
  /** OIDC creds that succeed: role -> jwt. */
  oidc?: { role: string; jwt: string };
  /** Client token minted by a successful approle/oidc login. */
  mintedToken?: string;
  /** lease_duration (seconds) returned by login. */
  leaseDuration?: number;
  /** KV v2 store: path -> data object. */
  kv?: Record<string, Record<string, unknown>>;
}

export function createVaultFake(options: VaultFakeOptions): {
  fetchImpl: FetchLike;
  /** Count of KV reads, to assert cache hits avoid network. */
  kvReadCount: () => number;
  /** Count of successful AppRole / OIDC logins. */
  loginCount: () => number;
  /** Every request, as `<METHOD> <path>`. */
  requests: string[];
  /** End every minted session, as Vault does when a lease is revoked. */
  revokeSessions: () => void;
  /** Change what the fake accepts, as an operator does in Vault. */
  options: VaultFakeOptions;
} {
  const mount = options.mount ?? "secret";
  const live = new Set<string>();
  let logins = 0;
  const requests: string[] = [];
  const mint = () => {
    logins++;
    const token = options.mintedToken ?? `minted-client-token-${logins}`;
    live.add(token);
    return token;
  };
  const lease = options.leaseDuration ?? 3600;
  const kv = options.kv ?? {};
  let kvReads = 0;

  const fetchImpl: FetchLike = (url, init) => {
    const base = trimTrailingSlashes(options.address);
    const path = url.replace(`${base}/v1/`, "");
    const method = init?.method ?? "GET";
    const token = init?.headers?.["X-Vault-Token"];
    const authenticated =
      token !== undefined && (live.has(token) || token === options.validToken);
    requests.push(`${method} ${path}`);

    // Token self-lookup
    if (path === "auth/token/lookup-self") {
      if (token && token === options.validToken) {
        return jsonResponse(200, { data: { id: token } });
      }
      return jsonResponse(403, { errors: ["permission denied"] });
    }

    // AppRole login
    if (path === "auth/approle/login" && method === "POST") {
      const body = JSON.parse(init?.body ?? "{}") as {
        role_id?: string;
        secret_id?: string;
      };
      if (
        options.approle &&
        body.role_id === options.approle.roleId &&
        body.secret_id === options.approle.secretId
      ) {
        return jsonResponse(200, {
          auth: { client_token: mint(), lease_duration: lease },
        });
      }
      return jsonResponse(400, { errors: ["invalid role or secret id"] });
    }

    // OIDC / JWT login
    if (path === "auth/jwt/login" && method === "POST") {
      const body = JSON.parse(init?.body ?? "{}") as {
        role?: string;
        jwt?: string;
      };
      if (
        options.oidc &&
        body.role === options.oidc.role &&
        body.jwt === options.oidc.jwt
      ) {
        return jsonResponse(200, {
          auth: { client_token: mint(), lease_duration: lease },
        });
      }
      return jsonResponse(400, { errors: ["invalid jwt"] });
    }

    // KV v2 read: <mount>/data/<path>
    const kvPrefix = `${mount}/data/`;
    if (path.startsWith(kvPrefix) && method === "GET") {
      // Only an authenticated token may read.
      if (!authenticated) {
        return jsonResponse(403, { errors: ["permission denied"] });
      }
      const secretPath = path.slice(kvPrefix.length);
      const data = kv[secretPath];
      if (!data) {
        return jsonResponse(404, { errors: [] });
      }
      kvReads++;
      return jsonResponse(200, { data: { data } });
    }

    // KV v2 list: <mount>/metadata/<folder>?list=true
    const listPrefix = `${mount}/metadata/`;
    if (path.startsWith(listPrefix) && path.endsWith("?list=true")) {
      if (!authenticated) {
        return jsonResponse(403, { errors: ["permission denied"] });
      }
      const folder = `${path.slice(listPrefix.length, -"?list=true".length)}/`;
      const keys = new Set(
        Object.keys(kv)
          .filter((key) => key.startsWith(folder))
          .map((key) => {
            const [first, ...nested] = key.slice(folder.length).split("/");
            return nested.length > 0 ? `${first}/` : first;
          }),
      );
      return keys.size > 0
        ? jsonResponse(200, { data: { keys: [...keys] } })
        : jsonResponse(404, { errors: [] });
    }

    return jsonResponse(404, { errors: ["no handler for route"] });
  };

  return {
    fetchImpl,
    kvReadCount: () => kvReads,
    loginCount: () => logins,
    requests,
    revokeSessions: () => live.clear(),
    options,
  };
}
