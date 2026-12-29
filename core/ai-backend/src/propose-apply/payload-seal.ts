import { decrypt, encrypt } from "@checkstack/backend-api/host";

/**
 * A proposal waits for its answer in the database, so its payload is stored
 * encrypted with the platform key: a change that sets a secret has to carry
 * the secret, and a database dump must not show it.
 *
 * The sealed form is a STRING, never an object. A server of an older version
 * does not know it, and no tool takes a string for its input, so such a server
 * refuses the proposal instead of running the tool with empty arguments.
 */
export function sealPayload(payload: unknown): string {
  return encrypt(JSON.stringify(payload ?? null));
}

/** The payload of a stored proposal. An object was stored before payloads were sealed. */
export function openPayload(stored: unknown): unknown {
  if (typeof stored !== "string") return stored;
  const payload: unknown = JSON.parse(decrypt(stored));
  return payload;
}
