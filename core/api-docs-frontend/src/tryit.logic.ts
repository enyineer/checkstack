import {
  encodeQueryString,
  type Availability,
  type EndpointDetail,
} from "@checkstack/api-docs-common";
import { extractErrorMessage, type JsonValue, type ResultEnvelope } from "@checkstack/common";
import { z } from "zod";

const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);

export type ParsedInput =
  | { ok: true; value: JsonValue | undefined }
  | { ok: false; error: string };

/** Parse the JSON the person typed; empty text means "no input". */
export function parseInputText({ text }: { text: string }): ParsedInput {
  if (text.trim() === "") return { ok: true, value: undefined };
  try {
    const parsed = JsonValueSchema.safeParse(JSON.parse(text));
    return parsed.success
      ? { ok: true, value: parsed.data }
      : { ok: false, error: "The input must be JSON." };
  } catch (error) {
    return {
      ok: false,
      error: extractErrorMessage(error, "Invalid JSON."),
    };
  }
}

export interface TryItPlan {
  /** The request can be sent (valid input, the caller may call it). */
  canSend: boolean;
  /** Why it cannot be sent, shown instead of the button. */
  blockedReason?: string;
  /** A write: the person must confirm before it is sent. */
  requiresConfirmation: boolean;
  confirmation?: { title: string; message: string; variant: "warning" | "danger" };
  /** Same-origin request carrying the signed-in session; no secret is involved. */
  request?: { url: string; init: RequestInit };
}

/**
 * Decide whether and how an endpoint can be tried from the page. Reads are
 * sent on click; every write (mutate or destructive) needs an explicit
 * confirmation that names its side effects. Nothing is sent when the caller's
 * own access (global OR team-scoped) says no, when the endpoint is backend-only,
 * or when the input is not valid JSON.
 */
export function planTryIt({
  endpoint,
  availability,
  inputText,
}: {
  endpoint: Pick<
    EndpointDetail,
    "id" | "path" | "method" | "effect" | "userType" | "sideEffects" | "inputEncoding"
  >;
  availability: Availability | undefined;
  inputText: string;
}): TryItPlan {
  const write = endpoint.effect !== "read";
  const none: TryItPlan = { canSend: false, requiresConfirmation: write };
  if (endpoint.userType === "service" || endpoint.userType === "anonymous") {
    return {
      ...none,
      blockedReason:
        endpoint.userType === "service"
          ? "Backend-to-backend endpoint: it cannot be called from the browser."
          : "Used before sign-in; it cannot be tried from here.",
    };
  }
  if (availability && !availability.available) {
    return { ...none, blockedReason: availability.reason };
  }
  const parsed = parseInputText({ text: inputText });
  if (!parsed.ok) {
    return { ...none, blockedReason: `Fix the input first: ${parsed.error}` };
  }
  const isGet = endpoint.method === "GET";
  const query = isGet ? encodeQueryString({ input: parsed.value }) : "";
  const request = {
    url: `${endpoint.path}${query ? `?${query}` : ""}`,
    init: {
      method: endpoint.method,
      credentials: "same-origin" as const,
      headers: isGet ? undefined : { "Content-Type": "application/json" },
      body: isGet ? undefined : JSON.stringify(parsed.value ?? {}),
    },
  };
  if (!write) return { canSend: true, requiresConfirmation: false, request };
  const effects = endpoint.sideEffects.filter((text) => !text.startsWith("None."));
  const destructive = endpoint.effect === "destructive";
  return {
    canSend: true,
    requiresConfirmation: true,
    confirmation: {
      title: destructive ? "Run this destructive call?" : "Send this write request?",
      message: [
        `This really calls ${endpoint.id} on this instance as you, with your access.`,
        destructive ? "It removes or irreversibly changes data." : "It changes data.",
        ...(effects.length > 0 ? [`Side effects: ${effects.join(" ")}`] : []),
      ].join(" "),
      variant: destructive ? "danger" : "warning",
    },
    request,
  };
}

/** Cap a response body for display (never render an unbounded payload). */
export function formatResponseBody({
  text,
  max = 20_000,
}: {
  text: string;
  max?: number;
}): { body: string; truncated: boolean } {
  let pretty = text;
  try {
    pretty = JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    // not JSON: show as is
  }
  return pretty.length > max
    ? { body: `${pretty.slice(0, max)}\n...`, truncated: true }
    : { body: pretty, truncated: false };
}

/** Body text kept for the viewer (it virtualizes, but a cap keeps memory flat). */
const TRY_IT_BODY_CAP = 1_000_000;

/**
 * A Try it response as a `ResultEnvelope`: a status under 400 passed, any
 * other failed (the request completed), the body and headers as sections.
 */
export function tryItEnvelope({
  status,
  statusText,
  durationMs,
  contentType,
  text,
  headers,
}: {
  status: number;
  statusText?: string;
  durationMs: number;
  contentType?: string;
  text: string;
  headers: ReadonlyArray<[string, string]>;
}): ResultEnvelope {
  const byteLength = new TextEncoder().encode(text).byteLength;
  const truncated = text.length > TRY_IT_BODY_CAP;
  return {
    verdict: status < 400 ? "passed" : "failed",
    summary: `HTTP ${status}${statusText ? ` ${statusText}` : ""}`,
    durationMs,
    sections: [
      {
        kind: "body",
        id: "body",
        label: "Response",
        ...(contentType ? { contentType } : {}),
        text: truncated ? text.slice(0, TRY_IT_BODY_CAP) : text,
        byteLength,
        ...(truncated ? { truncatedAt: TRY_IT_BODY_CAP } : {}),
      },
      { kind: "headers", id: "headers", label: "Headers", entries: headers.slice(0, 500) },
    ],
  };
}

/** A Try it request that never got a response (network, CORS, abort). */
export function tryItErrorEnvelope({ message }: { message: string }): ResultEnvelope {
  return {
    verdict: "transportFailure",
    summary: message,
    sections: [],
  };
}
