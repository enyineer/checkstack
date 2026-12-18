import type { RegisteredAiTool } from "@checkstack/ai-backend-api";

/** A tool that matched a discovery query. */
export interface RankedTool {
  tool: RegisteredAiTool;
  /** Opaque relevance score (higher is better). */
  score: number;
}

/** Weights: a hit in the tool name outranks one in the plugin, then the prose. */
const NAME_WEIGHT = 8;
const PLUGIN_WEIGHT = 3;
const DESCRIPTION_WEIGHT = 1;

/**
 * Lowercase word tokens of `text`, splitting camelCase and any non-alphanumeric
 * separator, with a trailing plural "s" folded away so `systems` matches
 * `system`. Single characters are dropped.
 */
export function tokenizeForToolSearch(text: string): string[] {
  return text
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2)
    .map((token) =>
      token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token,
    );
}

function countTerms(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
}

/** Saturating term frequency: more occurrences help, with diminishing returns. */
function saturate(tf: number): number {
  return tf <= 0 ? 0 : (tf * 2.5) / (tf + 1.5);
}

/**
 * Rank `tools` against a keyword `query` by saturated term frequency over the
 * tool name, its plugin (the first name segment) and its description. Pure and
 * deterministic: ties break on tool name. Returns only tools that matched at
 * least one query term, best first, capped at `limit`.
 */
export function rankTools({
  tools,
  query,
  limit,
}: {
  tools: readonly RegisteredAiTool[];
  query: string;
  limit: number;
}): RankedTool[] {
  const terms = [...new Set(tokenizeForToolSearch(query))];
  if (terms.length === 0 || limit <= 0) return [];

  const scored: RankedTool[] = [];
  for (const tool of tools) {
    const name = countTerms(tokenizeForToolSearch(tool.name));
    const plugin = countTerms(
      tokenizeForToolSearch(tool.name.split(/[._]/)[0] ?? ""),
    );
    const description = countTerms(tokenizeForToolSearch(tool.description));
    let score = 0;
    for (const term of terms) {
      score += NAME_WEIGHT * saturate(name.get(term) ?? 0);
      score += PLUGIN_WEIGHT * saturate(plugin.get(term) ?? 0);
      score += DESCRIPTION_WEIGHT * saturate(description.get(term) ?? 0);
    }
    if (score > 0) scored.push({ tool, score });
  }
  return scored
    .toSorted((a, b) =>
      b.score === a.score
        ? a.tool.name.localeCompare(b.tool.name)
        : b.score - a.score,
    )
    .slice(0, limit);
}
