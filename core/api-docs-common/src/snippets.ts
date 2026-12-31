/**
 * Request snippets (curl, fetch, typed SDK) for one endpoint. Pure: the same
 * generator feeds the reference page and the `api-docs.getEndpoint` MCP tool,
 * so what a person copies and what an agent reads never differ.
 */
import type { JsonValue } from "@checkstack/common";
import { trimTrailingSlashes } from "@checkstack/common";

/** Placeholder every snippet reads the application key from. Never a real secret. */
export const API_KEY_ENV_VAR = "CHECKSTACK_API_KEY";

export type InputEncoding = "query" | "body";

/**
 * Flatten a JSON input into oRPC's bracket-notation query pairs:
 * `{ a: { b: 1 }, ids: ["x", "y"] }` -> `a[b]=1`, `ids[0]=x`, `ids[1]=y`.
 * `null` and empty arrays cannot be expressed in a query string and are
 * skipped (a GET input that needs them is not encodable; the docs say so).
 */
export function encodeQueryPairs({
  input,
}: {
  input: JsonValue | undefined;
}): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const walk = (value: JsonValue, key: string): void => {
    if (value === null) return;
    if (Array.isArray(value)) {
      for (const [index, entry] of value.entries()) walk(entry, `${key}[${index}]`);
      return;
    }
    if (typeof value === "object") {
      for (const [name, entry] of Object.entries(value)) {
        walk(entry, key ? `${key}[${name}]` : name);
      }
      return;
    }
    pairs.push([key, String(value)]);
  };
  if (input !== undefined && input !== null) walk(input, "");
  return pairs;
}

/** `a[b]=1&c=2` with URL-encoded values; the brackets stay readable. */
export function encodeQueryString({
  input,
}: {
  input: JsonValue | undefined;
}): string {
  return encodeQueryPairs({ input })
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
}

export interface RequestExamples {
  /** Full URL, with the query string for query endpoints. */
  url: string;
  method: "GET" | "POST";
  /** JSON body text for body endpoints; undefined for GET. */
  body?: string;
  curl: string;
  fetch: string;
  sdk: string;
}

function shellQuote(text: string): string {
  return `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

function indent({ text, by }: { text: string; by: number }): string {
  const pad = " ".repeat(by);
  return text
    .split("\n")
    .map((line, index) => (index === 0 || line === "" ? line : pad + line))
    .join("\n");
}

function sdkKey(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
}

/**
 * Build the three request snippets for one endpoint.
 *
 * @param baseUrl origin the REST API is reachable at, no trailing slash
 * @param path full REST path, e.g. `/rest/catalog/v1/listSystems`
 * @param encoding how the input travels: query string (reads) or JSON body
 * @param input example input; `undefined` for an endpoint without input
 */
export function buildRequestExamples({
  baseUrl,
  path,
  encoding,
  input,
  plugin,
  procedure,
}: {
  baseUrl: string;
  path: string;
  encoding: InputEncoding;
  input: JsonValue | undefined;
  plugin: string;
  procedure: string;
}): RequestExamples {
  const origin = trimTrailingSlashes(baseUrl);
  const method = encoding === "query" ? "GET" : "POST";
  const query = encoding === "query" ? encodeQueryString({ input }) : "";
  const url = `${origin}${path}${query ? `?${query}` : ""}`;
  const body =
    encoding === "body" ? JSON.stringify(input ?? {}, null, 2) : undefined;

  const curlLines = [
    `curl ${method === "POST" ? "-X POST " : ""}${shellQuote(url)}`,
    `  -H "Authorization: Bearer $${API_KEY_ENV_VAR}"`,
  ];
  if (body !== undefined) {
    curlLines.push(
      `  -H "Content-Type: application/json"`,
      `  -d ${shellQuote(body)}`,
    );
  }
  const curl = curlLines.join(" \\\n");

  const headerLines = [
    ...(body === undefined ? [] : [`    "Content-Type": "application/json",`]),
    `    Authorization: \`Bearer \${process.env.${API_KEY_ENV_VAR}}\`,`,
  ];
  const fetchSnippet = [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  method: "${method}",`,
    `  headers: {`,
    ...headerLines,
    `  },`,
    ...(body === undefined ? [] : [`  body: JSON.stringify(${indent({ text: body, by: 2 })}),`]),
    `});`,
    `if (!response.ok) throw new Error(await response.text()); // { code, status, message, data? }`,
    `const result = await response.json();`,
  ].join("\n");

  const args =
    input === undefined ? "" : indent({ text: JSON.stringify(input, null, 2), by: 0 });
  const sdk = [
    `import { createCheckstackClient } from "@checkstack/sdk";`,
    ``,
    `const client = createCheckstackClient({`,
    `  baseUrl: ${JSON.stringify(`${origin}/rest`)},`,
    `  headers: { Authorization: \`Bearer \${process.env.${API_KEY_ENV_VAR}}\` },`,
    `});`,
    ``,
    `const result = await client${sdkKey(plugin)}${sdkKey(procedure)}(${args});`,
  ].join("\n");

  return { url, method, ...(body === undefined ? {} : { body }), curl, fetch: fetchSnippet, sdk };
}
