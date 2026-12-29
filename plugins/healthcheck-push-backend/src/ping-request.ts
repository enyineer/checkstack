import { z } from "zod";
import { toStorableRecord, toStorableText } from "@checkstack/healthcheck-common";
import { PUSH_API_PATH, isPushTokenShape } from "@checkstack/healthcheck-push-common";

/** Largest request body a ping accepts. The platform mount enforces it too. */
export const MAX_PING_BODY_BYTES = 64 * 1024;

/** What the path of a ping asks for. */
export type PingAction =
  | { kind: "ok" }
  | { kind: "start" }
  | { kind: "fail" }
  | { kind: "exit"; exitCode: number };

/** The token and action a ping path carries, or why it is not a ping path. */
export type ParsedPingPath =
  | { ok: true; token: string | undefined; action: PingAction }
  | { ok: false };

const EXIT_CODE_PATTERN = /^\d{1,4}$/;

/**
 * Parse `/api/push[/<token>][/<action>]`. A token is 22 base64url characters;
 * the action is `start`, `fail` or an exit code (digits). With the token in an
 * `Authorization: Bearer` header the path is `/api/push[/<action>]`. Any other
 * shape is NOT a ping path (the handler answers its uniform 404).
 */
export function parsePingPath({ pathname }: { pathname: string }): ParsedPingPath {
  if (pathname !== PUSH_API_PATH && !pathname.startsWith(`${PUSH_API_PATH}/`)) {
    return { ok: false };
  }
  const segments = pathname
    .slice(PUSH_API_PATH.length)
    .split("/")
    .filter((segment) => segment.length > 0);
  if (segments.length > 2) return { ok: false };

  let token: string | undefined;
  let actionSegment: string | undefined;
  const [first, second] = segments;
  if (first !== undefined && isPushTokenShape(first)) {
    token = first;
    actionSegment = second;
  } else {
    // Bearer form: the only segment (if any) is the action.
    if (second !== undefined) return { ok: false };
    actionSegment = first;
  }

  if (actionSegment === undefined) return { ok: true, token, action: { kind: "ok" } };
  if (actionSegment === "start") return { ok: true, token, action: { kind: "start" } };
  if (actionSegment === "fail") return { ok: true, token, action: { kind: "fail" } };
  if (EXIT_CODE_PATTERN.test(actionSegment)) {
    return {
      ok: true,
      token,
      action: { kind: "exit", exitCode: Number.parseInt(actionSegment, 10) },
    };
  }
  return { ok: false };
}

/** The bearer token of an `Authorization` header, when it has the token shape. */
export function bearerToken({ headers }: { headers: Headers }): string | undefined {
  const raw = headers.get("authorization")?.trim();
  if (!raw) return undefined;
  const scheme = /^Bearer\s+/i.exec(raw);
  if (!scheme) return undefined;
  const candidate = raw.slice(scheme[0].length).trim();
  return isPushTokenShape(candidate) ? candidate : undefined;
}

/** The fields a ping body or query may carry, after validation. */
export interface PingFields {
  status?: "ok" | "fail";
  message?: string;
  exitCode?: number;
  durationMs?: number;
  /** JSON text of the payload. */
  payload?: string;
}

/** A ping that cannot be understood (answered 400). */
export class PingRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PingRequestError";
  }
}

const MESSAGE_MAX = 2000;
const PAYLOAD_MAX = 16_384;

const STATUS_ALIASES: Record<string, "ok" | "fail"> = {
  ok: "ok",
  success: "ok",
  fail: "fail",
  failure: "fail",
  error: "fail",
};

const intField = z.coerce.number().int().min(-1_000_000).max(1_000_000);
const durationField = z.coerce.number().int().min(0).max(30 * 24 * 3600 * 1000);

type RawFields = Record<string, unknown>;

const KNOWN_FIELD_KEYS = new Set([
  "status",
  "message",
  "msg",
  "m",
  "exitCode",
  "exit",
  "code",
  "durationMs",
  "duration",
  "payload",
  "data",
]);

function firstOf({ raw, keys }: { raw: RawFields; keys: string[] }): unknown {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== "") return raw[key];
  }
  return undefined;
}

/**
 * The payload without the characters the database refuses. They can hide
 * behind an escape in the JSON text and only appear once a rule reads a value
 * out of it; a payload without such an escape is kept to the letter.
 */
function storablePayload({ text }: { text: string }): string {
  if (!/\\u(?:0000|d[89a-f])/i.test(text)) return toStorableText(text);
  return JSON.stringify(toStorableRecord({ payload: JSON.parse(text) }).payload);
}

/** Validate loosely-typed fields (from the query, a form or JSON) into ping fields. */
export function readPingFields({ raw }: { raw: RawFields }): PingFields {
  const fields: PingFields = {};

  const status = firstOf({ raw, keys: ["status"] });
  if (status !== undefined) {
    const mapped = STATUS_ALIASES[String(status).toLowerCase()];
    if (!mapped) throw new PingRequestError('status must be "ok" or "fail".');
    fields.status = mapped;
  }

  const message = firstOf({ raw, keys: ["message", "msg", "m"] });
  if (message !== undefined) {
    // After the cut: it can split an emoji, which the database refuses.
    fields.message = toStorableText(String(message).slice(0, MESSAGE_MAX));
  }

  const exit = firstOf({ raw, keys: ["exitCode", "exit", "code"] });
  if (exit !== undefined) {
    const parsed = intField.safeParse(exit);
    if (!parsed.success) throw new PingRequestError("exitCode must be an integer.");
    fields.exitCode = parsed.data;
  }

  const duration = firstOf({ raw, keys: ["durationMs", "duration"] });
  if (duration !== undefined) {
    const parsed = durationField.safeParse(duration);
    if (!parsed.success) {
      throw new PingRequestError("duration must be a whole number of milliseconds.");
    }
    fields.durationMs = parsed.data;
  }

  const payload = firstOf({ raw, keys: ["payload", "data"] });
  if (payload !== undefined) {
    let text: string;
    if (typeof payload === "string") {
      try {
        JSON.parse(payload);
      } catch {
        throw new PingRequestError("payload must be valid JSON.");
      }
      text = payload;
    } else {
      text = JSON.stringify(payload);
    }
    if (text.length > PAYLOAD_MAX) {
      throw new PingRequestError(`payload must be at most ${PAYLOAD_MAX} characters of JSON.`);
    }
    fields.payload = storablePayload({ text });
  }
  return fields;
}

/** Read at most `maxBytes` of the body. Returns `undefined` when it is larger. */
export async function readLimitedBody({
  request,
  maxBytes,
}: {
  request: Request;
  maxBytes: number;
}): Promise<Uint8Array | undefined> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) return undefined;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * Fields from the request: the query string first, then the body (a JSON
 * object, a form, or plain text which is the message). The body wins.
 */
export async function readPingRequestFields({
  request,
  maxBytes = MAX_PING_BODY_BYTES,
}: {
  request: Request;
  maxBytes?: number;
}): Promise<{ tooLarge: true } | { tooLarge: false; fields: PingFields }> {
  const url = new URL(request.url);
  const raw: RawFields = Object.fromEntries(url.searchParams.entries());

  if (request.method === "POST") {
    const bytes = await readLimitedBody({ request, maxBytes });
    if (bytes === undefined) return { tooLarge: true };
    if (bytes.byteLength > 0) {
      const text = new TextDecoder().decode(bytes);
      const type = (request.headers.get("content-type") ?? "").toLowerCase();
      if (type.includes("application/json")) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new PingRequestError("The body is not valid JSON.");
        }
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new PingRequestError("A JSON body must be an object.");
        }
        Object.assign(raw, parsed);
      } else if (type.includes("application/x-www-form-urlencoded")) {
        const form = Object.fromEntries(new URLSearchParams(text).entries());
        // `curl --data 'backup failed'` sends a form content type with no
        // field names: that text is the message.
        if (Object.keys(form).some((key) => KNOWN_FIELD_KEYS.has(key))) {
          Object.assign(raw, form);
        } else {
          raw.message = text;
        }
      } else {
        // Anything else (curl --data, text/plain): the body is the message.
        raw.message = text;
      }
    }
  }
  return { tooLarge: false, fields: readPingFields({ raw }) };
}
