/**
 * SIP digest authentication (RFC 3261 section 22, RFC 8760 for SHA-256).
 * Supports MD5 and SHA-256, `qop=auth` and the legacy no-qop form.
 */
import { createHash, randomBytes } from "node:crypto";

export type DigestAlgorithm = "MD5" | "SHA-256";

export interface DigestChallenge {
  realm: string;
  nonce: string;
  opaque?: string;
  algorithm: DigestAlgorithm;
  /** `auth` when the server offers it (we never use `auth-int`). */
  qop?: "auth";
  stale: boolean;
}

/** Parse the `key=value, key="quoted"` parameters of a `Digest ...` challenge. */
function parseParams({ text }: { text: string }): Record<string, string> {
  const params: Record<string, string> = {};
  let index = 0;
  while (index < text.length) {
    const equals = text.indexOf("=", index);
    if (equals === -1) break;
    const key = text
      .slice(index, equals)
      .replace(/^[\s,]+/, "")
      .trim()
      .toLowerCase();
    let cursor = equals + 1;
    while (text[cursor] === " ") cursor++;
    let value = "";
    if (text[cursor] === '"') {
      cursor++;
      while (cursor < text.length && text[cursor] !== '"') {
        if (text[cursor] === "\\" && cursor + 1 < text.length) cursor++;
        value += text[cursor];
        cursor++;
      }
      cursor++; // closing quote
    } else {
      const end = text.indexOf(",", cursor);
      const stop = end === -1 ? text.length : end;
      value = text.slice(cursor, stop).trim();
      cursor = stop;
    }
    if (key.length > 0) params[key] = value;
    index = cursor;
  }
  return params;
}

/**
 * Pick the strongest supported challenge from one or more
 * `WWW-Authenticate` / `Proxy-Authenticate` header values. Returns
 * `undefined` when none uses a supported scheme and algorithm.
 */
export function selectChallenge({
  values,
}: {
  values: string[];
}): DigestChallenge | undefined {
  const candidates: DigestChallenge[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!/^digest\s/i.test(trimmed)) continue;
    const params = parseParams({ text: trimmed.slice(6) });
    const rawAlgorithm = (params.algorithm ?? "MD5").toUpperCase();
    if (rawAlgorithm !== "MD5" && rawAlgorithm !== "SHA-256") continue;
    if (params.realm === undefined || params.nonce === undefined) continue;
    const qopOptions = (params.qop ?? "")
      .split(",")
      .map((option) => option.trim().toLowerCase())
      .filter((option) => option.length > 0);
    const qop = qopOptions.includes("auth") ? ("auth" as const) : undefined;
    // A qop list that only offers auth-int is unsupported.
    if (qopOptions.length > 0 && qop === undefined) continue;
    candidates.push({
      realm: params.realm,
      nonce: params.nonce,
      opaque: params.opaque,
      algorithm: rawAlgorithm,
      qop,
      stale: (params.stale ?? "").toLowerCase() === "true",
    });
  }
  return candidates.find((c) => c.algorithm === "SHA-256") ?? candidates[0];
}

function hash({
  algorithm,
  input,
}: {
  algorithm: DigestAlgorithm;
  input: string;
}): string {
  return createHash(algorithm === "SHA-256" ? "sha256" : "md5")
    .update(input)
    .digest("hex");
}

export interface DigestCredentials {
  username: string;
  password: string;
}

export interface BuildAuthorizationArgs {
  challenge: DigestChallenge;
  credentials: DigestCredentials;
  method: string;
  uri: string;
  /** Nonce count for this nonce (1 for the first use). */
  nonceCount: number;
  /** Override for tests; random by default. */
  cnonce?: string;
}

/** Build the value of an `Authorization` / `Proxy-Authorization` header. */
export function buildAuthorization({
  challenge,
  credentials,
  method,
  uri,
  nonceCount,
  cnonce = randomBytes(8).toString("hex"),
}: BuildAuthorizationArgs): string {
  const { algorithm } = challenge;
  const ha1 = hash({
    algorithm,
    input: `${credentials.username}:${challenge.realm}:${credentials.password}`,
  });
  const ha2 = hash({ algorithm, input: `${method}:${uri}` });
  const nc = nonceCount.toString(16).padStart(8, "0");
  const response =
    challenge.qop === "auth"
      ? hash({
          algorithm,
          input: `${ha1}:${challenge.nonce}:${nc}:${cnonce}:auth:${ha2}`,
        })
      : hash({ algorithm, input: `${ha1}:${challenge.nonce}:${ha2}` });
  const parts = [
    `username="${credentials.username}"`,
    `realm="${challenge.realm}"`,
    `nonce="${challenge.nonce}"`,
    `uri="${uri}"`,
    `response="${response}"`,
    `algorithm=${algorithm}`,
  ];
  if (challenge.opaque !== undefined)
    parts.push(`opaque="${challenge.opaque}"`);
  if (challenge.qop === "auth")
    parts.push(`qop=auth`, `cnonce="${cnonce}"`, `nc=${nc}`);
  return `Digest ${parts.join(", ")}`;
}
