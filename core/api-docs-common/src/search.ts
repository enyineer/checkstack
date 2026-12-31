/**
 * Endpoint search shared by the backend (ranked `searchEndpoints`) and the
 * reference page (instant client-side filtering): one scoring rule, so the
 * same words find the same endpoints in the UI and over MCP.
 */
import type { EndpointSummary } from "./schemas";

function tokens(text: string): string[] {
  return text
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Score how well `query` matches an endpoint. 0 means no match. Every query
 * word must match (as a prefix of a word in the name, plugin, path or
 * summary); name hits outweigh summary hits.
 */
export function scoreEndpoint({
  endpoint,
  query,
}: {
  endpoint: Pick<EndpointSummary, "id" | "procedure" | "plugin" | "pluginTitle" | "summary" | "path">;
  query: string;
}): number {
  const words = tokens(query);
  if (words.length === 0) return 1;
  const name = tokens(endpoint.procedure);
  const plugin = tokens(`${endpoint.plugin} ${endpoint.pluginTitle}`);
  const summary = tokens(endpoint.summary);
  const path = endpoint.path.toLowerCase();
  const compact = query.toLowerCase().replaceAll(/\s+/g, "");
  let total = 0;
  for (const word of words) {
    let best = 0;
    if (name.includes(word)) best = 10;
    else if (name.some((n) => n.startsWith(word))) best = 7;
    else if (plugin.includes(word)) best = 5;
    else if (plugin.some((n) => n.startsWith(word))) best = 4;
    else if (summary.includes(word)) best = 3;
    else if (summary.some((n) => n.startsWith(word))) best = 2;
    else if (path.includes(word)) best = 1;
    if (best === 0) return 0;
    total += best;
  }
  if (endpoint.id.toLowerCase() === compact || endpoint.procedure.toLowerCase() === compact) {
    total += 20;
  }
  return total;
}

/** Filter and rank endpoints for `query` (stable for equal scores). */
export function searchEndpointList<T extends Parameters<typeof scoreEndpoint>[0]["endpoint"]>({
  endpoints,
  query,
}: {
  endpoints: T[];
  query: string | undefined;
}): T[] {
  const text = query?.trim() ?? "";
  if (!text) return endpoints;
  return endpoints
    .map((endpoint, index) => ({ endpoint, index, score: scoreEndpoint({ endpoint, query: text }) }))
    .filter((entry) => entry.score > 0)
    .toSorted((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.endpoint);
}
