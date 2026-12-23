/**
 * A minimal HTTP client that speaks the plain RPC wire format (`{ json: input }`
 * in, `{ json: output }` out) of EVERY release under test. It deliberately uses
 * no generated client or contract of this branch: the old release and an old
 * API client know nothing about them.
 */
import { z } from "zod";

const envelopeSchema = z.object({ json: z.unknown().optional() });
const apiErrorSchema = z.object({
  json: z.object({ code: z.string().optional(), message: z.string().optional() }).loose(),
});

export class ApiCallError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = "ApiCallError";
  }
}

/** The wire form of an input: a `Date` travels as ISO text plus a `meta` entry (type code 1). */
function encodeInput({ input }: { input: unknown }): unknown {
  if (input === undefined) return {};
  const meta: [number, ...(string | number)[]][] = [];
  const visit = (value: unknown, path: (string | number)[]): void => {
    if (value instanceof Date) meta.push([1, ...path]);
    else if (Array.isArray(value)) for (const [index, item] of value.entries()) visit(item, [...path, index]);
    else if (typeof value === "object" && value !== null) {
      for (const [key, item] of Object.entries(value)) visit(item, [...path, key]);
    }
  };
  visit(input, []);
  return meta.length > 0 ? { json: input, meta } : { json: input };
}

export interface ApiClient {
  baseUrl: string;
  headers: Record<string, string>;
  /** `path` is `<plugin>/<procedure>` (or `<plugin>/v1/<procedure>`). */
  call(args: { path: string; input?: unknown }): Promise<unknown>;
  at(args: { baseUrl: string }): ApiClient;
}

export function createClient({
  baseUrl,
  headers,
}: {
  baseUrl: string;
  headers: Record<string, string>;
}): ApiClient {
  return {
    baseUrl,
    headers,
    at: (next) => createClient({ baseUrl: next.baseUrl, headers }),
    call: async ({ path, input }) => {
      const response = await fetch(`${baseUrl}/api/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: baseUrl, ...headers },
        body: JSON.stringify(encodeInput({ input })),
      });
      const text = await response.text();
      let body: unknown;
      try {
        body = text === "" ? {} : JSON.parse(text);
      } catch {
        throw new ApiCallError(response.status, undefined, `${path}: ${response.status} ${text.slice(0, 300)}`);
      }
      if (!response.ok) {
        const parsed = apiErrorSchema.safeParse(body);
        throw new ApiCallError(
          response.status,
          parsed.data?.json.code,
          `${path}: ${response.status} ${parsed.data?.json.code ?? ""} ${parsed.data?.json.message ?? ""} ${text.slice(0, 1200)}`,
        );
      }
      return envelopeSchema.parse(body).json;
    },
  };
}

export async function signIn({
  baseUrl,
  email,
  password,
}: {
  baseUrl: string;
  email: string;
  password: string;
}): Promise<ApiClient> {
  const attempt = (): Promise<Response> =>
    fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl },
      body: JSON.stringify({ email, password }),
    });
  let response = await attempt();
  // Everybody here signs in from one address, so the brute-force limit applies.
  for (let tries = 0; response.status === 429 && tries < 6; tries += 1) {
    const seconds = Number(response.headers.get("x-retry-after") ?? response.headers.get("retry-after")) || 10;
    await Bun.sleep(Math.min(seconds, 60) * 1000);
    response = await attempt();
  }
  if (!response.ok) {
    throw new Error(`sign-in as ${email} failed: ${response.status} ${await response.text()}`);
  }
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return createClient({ baseUrl, headers: { cookie } });
}
