import { ORPCError } from "@orpc/server";
import { StandardRPCJsonSerializer } from "@orpc/client/standard";
import { type LegacyApi } from "@checkstack/backend-api";
import { LegacyProcedureGoneError } from "@checkstack/backend-api/host";
import {
  buildVersionedApiPath,
  DEFAULT_API_VERSION,
  type ApiProtocolPrefix,
} from "@checkstack/common/host";
import { z } from "zod";

/**
 * Serves a request to an unversioned API path the way 0.x did (see `LegacyApi`
 * in backend-api). It decodes the input, lets the plugin's translation call the
 * current procedures, and encodes what comes back in the protocol of the
 * request. Every call is dispatched as an ordinary request with the caller's own
 * headers, so authentication and authorization are the current ones, once.
 */

const legacyApis = new Map<string, LegacyApi>();

export function setPluginLegacyApi({
  pluginId,
  legacyApi,
}: {
  pluginId: string;
  legacyApi: LegacyApi;
}): void {
  legacyApis.set(pluginId, legacyApi);
}

export function clearPluginLegacyApi({ pluginId }: { pluginId: string }): void {
  legacyApis.delete(pluginId);
}

/** A failed current call; its response is returned to the client unchanged. */
class LegacyCallFailedError extends Error {
  constructor(readonly response: Response) {
    super(`legacy call failed with ${response.status}`);
    this.name = "LegacyCallFailedError";
  }
}

const serializer = new StandardRPCJsonSerializer();
const rpcEnvelopeSchema = z.object({
  json: z.unknown().optional(),
  meta: z.array(z.unknown()).optional(),
});

function decodeRpc({ text }: { text: string }): unknown {
  const envelope = rpcEnvelopeSchema.parse(JSON.parse(text));
  return serializer.deserialize(
    envelope.json,
    (envelope.meta ?? []) as Parameters<typeof serializer.deserialize>[1],
  );
}

function encodeRpc({ value }: { value: unknown }): string {
  const [json, meta] = serializer.serialize(value);
  return JSON.stringify(meta.length > 0 ? { json, meta } : { json });
}

/** The input of a request; undefined when it carries none. */
async function decodeInput({
  request,
  prefix,
}: {
  request: Request;
  prefix: ApiProtocolPrefix;
}): Promise<unknown> {
  const url = new URL(request.url);
  if (request.method === "GET") {
    if (prefix === "/rest") {
      const entries = [...url.searchParams];
      return entries.length > 0 ? Object.fromEntries(entries) : undefined;
    }
    const data = url.searchParams.get("data");
    return data === null ? undefined : decodeRpc({ text: data });
  }
  const text = await request.text();
  if (text.trim() === "") return undefined;
  return prefix === "/rest" ? (JSON.parse(text) as unknown) : decodeRpc({ text });
}

/**
 * The request for one current procedure, in the protocol and method of the
 * legacy one. A GET stays a GET: the current API refuses one that would change
 * something, which keeps a link on another site from acting as the visitor.
 */
function currentRequest({
  request,
  prefix,
  pluginId,
  procedure,
  input,
}: {
  request: Request;
  prefix: ApiProtocolPrefix;
  pluginId: string;
  procedure: string;
  input: unknown;
}): Request {
  const [target, name] = procedure.includes(".") ? procedure.split(".") : [pluginId, procedure];
  const url = new URL(request.url);
  url.search = "";
  url.pathname = `${buildVersionedApiPath({
    prefix,
    pluginId: target ?? pluginId,
    version: DEFAULT_API_VERSION,
  })}/${name}`;
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const { method } = request;
  if (prefix === "/api" && (method === "GET" || method === "HEAD")) {
    if (input !== undefined) {
      url.searchParams.set("data", encodeRpc({ value: input }));
    }
    return new Request(url, { method, headers });
  }
  if (prefix === "/rest" && method === "GET") {
    const query = z.record(z.string(), z.unknown()).parse(input ?? {});
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return new Request(url, { method: "GET", headers });
  }
  headers.set("content-type", "application/json");
  return new Request(url, {
    method: "POST",
    headers,
    body: prefix === "/rest" ? JSON.stringify(input ?? {}) : encodeRpc({ value: input }),
  });
}

function errorResponse({
  prefix,
  status,
  code,
  message,
}: {
  prefix: ApiProtocolPrefix;
  status: number;
  code: string;
  message: string;
}): Response {
  const body = { defined: false, code, status, message };
  return Response.json(prefix === "/rest" ? body : { json: body }, { status });
}

/**
 * Answer a request for a 0.x procedure, or undefined when the plugin declares
 * no translation for it (the request is then served as v1).
 */
export async function serveLegacyProcedure({
  request,
  prefix,
  pluginId,
  procedure,
  dispatch,
}: {
  request: Request;
  prefix: ApiProtocolPrefix;
  pluginId: string;
  procedure: string;
  dispatch: (request: Request) => Promise<Response>;
}): Promise<Response | undefined> {
  const api = legacyApis.get(pluginId);
  const legacy = api && Object.hasOwn(api, procedure) ? api[procedure] : undefined;
  if (!legacy) return undefined;

  const cookies: string[] = [];
  try {
    const output = await legacy({
      input: await decodeInput({ request, prefix }),
      call: async ({ procedure: current, input }) => {
        const response = await dispatch(
          currentRequest({ request, prefix, pluginId, procedure: current, input }),
        );
        if (!response.ok) throw new LegacyCallFailedError(response);
        cookies.push(...response.headers.getSetCookie());
        const text = await response.text();
        if (text.trim() === "") return;
        return prefix === "/rest" ? (JSON.parse(text) as unknown) : decodeRpc({ text });
      },
    });
    const headers = new Headers({ "content-type": "application/json" });
    for (const cookie of cookies) headers.append("set-cookie", cookie);
    return new Response(
      prefix === "/rest" ? JSON.stringify(output ?? null) : encodeRpc({ value: output }),
      { headers },
    );
  } catch (error) {
    if (error instanceof LegacyCallFailedError) return error.response;
    if (error instanceof LegacyProcedureGoneError) {
      return errorResponse({ prefix, status: 410, code: "GONE", message: error.message });
    }
    // A translation refuses like a procedure does (an unknown old id).
    if (error instanceof ORPCError) {
      const { status, code, message } = error;
      return errorResponse({ prefix, status, code: String(code), message });
    }
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      return errorResponse({
        prefix,
        status: 400,
        code: "BAD_REQUEST",
        message: "Malformed request",
      });
    }
    throw error;
  }
}
