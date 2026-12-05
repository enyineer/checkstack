import { qualifyAccessRuleId } from "@checkstack/common";
import {
  aiAccess,
  pluginMetadata as aiPluginMetadata,
  SearchDocsInputSchema,
  SearchDocsOutputSchema,
  GetDocInputSchema,
  GetDocOutputSchema,
  ListDocsInputSchema,
  ListDocsOutputSchema,
  type SearchDocsInput,
  type SearchDocsOutput,
  type GetDocInput,
  type GetDocOutput,
  type ListDocsInput,
  type ListDocsOutput,
} from "@checkstack/ai-common";
import { DOCS_INDEX, type DocsIndexEntry } from "../generated/docs-index";
import { rankDocs, isStrongTopHit, type RankedDocHit } from "./rank-docs";
import type { RegisteredAiTool } from "../tool-registry";
import { MAX_TOOL_RESULT_CHARS } from "../chat/result-clamp.logic";

/**
 * Hard cap on one `getDoc` result's SERIALIZED size. It must stay under the
 * transport clamp ({@link MAX_TOOL_RESULT_CHARS}): a clamped result is replaced
 * by a truncation envelope, and the MCP server then (correctly) omits
 * `structuredContent`, which strict MCP clients reject for a tool that
 * advertises an `outputSchema` ("has an output schema but did not return
 * structured content"). That broke every page over ~12k chars of JSON, e.g.
 * `user-guide/concepts/log-streams`. Long pages are paged instead, with
 * headroom for the JSON envelope.
 */
export const GET_DOC_RESULT_MAX_CHARS = MAX_TOOL_RESULT_CHARS - 2000;

/** A lone UTF-16 high surrogate (the first half of a split pair). */
const HIGH_SURROGATE = /^[\uD800-\uDBFF]$/;

/**
 * Cut one chunk of `content` starting at `offset` such that `measure(chunk)`
 * (the serialized size of the whole result carrying it) stays within
 * `maxChars`. Prefers to end on a line break so markdown is not split
 * mid-line, and never splits a UTF-16 surrogate pair. Always makes progress
 * (at least one character) so paging terminates.
 */
export function cutDocChunk({
  content,
  offset,
  maxChars,
  measure,
}: {
  content: string;
  offset: number;
  maxChars: number;
  measure: (chunk: string) => number;
}): { chunk: string; end: number } {
  if (measure(content.slice(offset)) <= maxChars) {
    return { chunk: content.slice(offset), end: content.length };
  }
  // Largest `end` whose chunk fits (serialized size grows with `end`).
  let lo = offset + 1;
  let hi = content.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(content.slice(offset, mid)) <= maxChars) lo = mid;
    else hi = mid - 1;
  }
  let end = lo;
  // Snap back to the last line break if that keeps at least half the chunk.
  const newline = content.lastIndexOf("\n", end - 1);
  if (newline >= offset && newline + 1 - offset >= (end - offset) / 2) {
    end = newline + 1;
  }
  // Never leave a high surrogate dangling at the end of a chunk.
  if (end - 1 > offset && HIGH_SURROGATE.test(content[end - 1] ?? "")) end -= 1;
  return { chunk: content.slice(offset, end), end };
}

/** The first slug segment is the page's top-level section (""=root landing). */
function sectionOf(slug: string): string {
  const seg = slug.split("/")[0];
  return seg.length > 0 ? seg : "(root)";
}

/** Guidance steering the model off the re-search loop and onto the sitemap. */
function searchNote(hits: RankedDocHit[]): string {
  if (hits.length === 0) {
    return (
      "No documentation matched. Do not retry with reworded queries; call " +
      "listDocs to see every page, and if no title fits, the docs do not cover " +
      "this: say so plainly rather than searching again."
    );
  }
  if (!isStrongTopHit(hits)) {
    return (
      "These are weak matches - they may just share a common word with your " +
      "query. If none of these titles/snippets actually address the question, do " +
      "not re-search with different wording: call listDocs to confirm coverage, " +
      "or conclude the docs do not cover it and say so."
    );
  }
  return "Read the most relevant page in full with getDoc before answering.";
}

/**
 * Documentation-grounding tools (`ai.searchDocs` + `ai.getDoc`, plan §2.5).
 * Both are composite `effect: "read"` tools: they compose the BUILD-TIME bundled
 * docs index (`DOCS_INDEX`, plan §3.4) rather than projecting a single oRPC
 * procedure, so they run their own `execute` in the chat loop's composite-read
 * path. Gated by `ai.chat.read`: any chat user may read the platform's own
 * public documentation; the docs carry no per-tenant data.
 *
 * The bundled index is identical on every pod (it is part of the same build
 * artifact), so a read returns the same answer everywhere — no pod-local state
 * (plan §7.2).
 */

/** The qualified access rule both docs tools require: `ai.chat.read`. */
const AI_CHAT_READ = qualifyAccessRuleId(aiPluginMetadata, aiAccess.chatUse);

/**
 * Builds `ai.searchDocs`: keyword/BM25-ish ranking over the bundled index. The
 * ranking itself is the pure, unit-tested {@link rankDocs}; this builder only
 * adapts the input/output to the wire contract.
 *
 * `index` is injectable for tests; production uses the bundled `DOCS_INDEX`.
 */
export function createSearchDocsTool({
  index = DOCS_INDEX,
}: {
  index?: readonly DocsIndexEntry[];
} = {}): RegisteredAiTool<SearchDocsInput, SearchDocsOutput> {
  return {
    name: "searchDocs",
    description:
      "Search Checkstack's own documentation by keyword and return the most " +
      "relevant pages with a short snippet and a relevance score from each, plus " +
      "a `note` telling you what to do next. Good for a targeted keyword lookup; " +
      "for an overview of what topics exist, prefer {{tool:ai.listDocs}}. Then " +
      "call {{tool:ai.getDoc}} to read a promising page in full. If the hits are " +
      "weak or off-topic, do not re-search with reworded queries: use " +
      "{{tool:ai.listDocs}} or conclude the docs do not cover it.",
    effect: "read",
    core: true,
    input: SearchDocsInputSchema,
    output: SearchDocsOutputSchema,
    requiredAccessRules: [AI_CHAT_READ],
    async execute({ input }) {
      const hits = rankDocs({ index, query: input.query, limit: input.limit });
      return { hits, note: searchNote(hits) };
    },
  };
}

/**
 * Builds `ai.listDocs`: the documentation sitemap. Returns every page's slug,
 * title, and description (optionally narrowed to one top-level section) so the
 * model can see the whole map at a glance, jump straight to the right page with
 * getDoc, and - crucially - tell when NO page covers a topic instead of looping
 * on `searchDocs`. Content is intentionally omitted (use getDoc for that).
 */
export function createListDocsTool({
  index = DOCS_INDEX,
}: {
  index?: readonly DocsIndexEntry[];
} = {}): RegisteredAiTool<ListDocsInput, ListDocsOutput> {
  return {
    name: "listDocs",
    description:
      "List the Checkstack documentation sitemap - every page's slug, title, and " +
      "description (pass an optional `section` like \"user-guide\" or " +
      "\"developer-guide\" to narrow). Use this to see what is and is not " +
      "documented and pick the exact page to read with {{tool:ai.getDoc}}, " +
      "instead of repeatedly searching. If no page covers the topic, the docs " +
      "do not cover it; say so rather than searching again.",
    effect: "read",
    core: true,
    input: ListDocsInputSchema,
    output: ListDocsOutputSchema,
    requiredAccessRules: [AI_CHAT_READ],
    async execute({ input }) {
      const sections = [
        ...new Set(index.map((e) => sectionOf(e.slug))),
      ].toSorted();
      const pages = index
        .filter((e) => !input.section || sectionOf(e.slug) === input.section)
        .map((e) => ({
          slug: e.slug,
          title: e.title,
          ...(e.description ? { description: e.description } : {}),
        }));
      const note =
        pages.length === 0
          ? `No pages in section "${input.section}". Available sections: ${sections.join(", ")}.`
          : "Pick the page whose title/description best fits and read it with getDoc. If none fits, the docs do not cover this - say so instead of searching.";
      return { pages, sections, note };
    },
  };
}

/**
 * Builds `ai.getDoc`: returns one documentation page's (frontmatter-stripped,
 * byte-capped) content by slug, paged so that every result fits within
 * {@link GET_DOC_RESULT_MAX_CHARS}. An unknown slug yields a clear error the
 * model can recover from (it can re-`searchDocs`).
 */
export function createGetDocTool({
  index = DOCS_INDEX,
}: {
  index?: readonly DocsIndexEntry[];
} = {}): RegisteredAiTool<GetDocInput, GetDocOutput> {
  return {
    name: "getDoc",
    description:
      "Read one Checkstack documentation page in full by its slug. Copy the " +
      "slug verbatim from a {{tool:ai.searchDocs}} or {{tool:ai.listDocs}} " +
      "result (for example \"user-guide/concepts/health-checks\"); a slug " +
      "guessed from the topic name will not resolve. Use this after " +
      "{{tool:ai.searchDocs}} or {{tool:ai.listDocs}} to ground an answer in " +
      "the page's actual content. A long page comes back in chunks: when the " +
      "result has a nextOffset, call again with that offset to read the rest.",
    effect: "read",
    core: true,
    input: GetDocInputSchema,
    output: GetDocOutputSchema,
    requiredAccessRules: [AI_CHAT_READ],
    async execute({ input }) {
      const entry = index.find((e) => e.slug === input.slug);
      if (!entry) {
        // The model likely constructed the slug from the topic rather than
        // copying one from searchDocs/listDocs. Point it at the closest real
        // pages (matched on the slug's own words) so it recovers in one step
        // instead of guessing again.
        const suggestions = rankDocs({
          index,
          query: input.slug.replaceAll(/[/-]/g, " "),
          limit: 3,
        });
        const didYouMean =
          suggestions.length > 0
            ? ` Did you mean one of: ${suggestions
                .map((s) => `"${s.slug}"`)
                .join(", ")}?`
            : "";
        throw new Error(
          `No documentation page with slug "${input.slug}". Slugs must come from ` +
            `searchDocs or listDocs results, not be guessed.${didYouMean} ` +
            "Call listDocs to see every page, or conclude the docs do not cover " +
            "this.",
        );
      }
      const offset = input.offset ?? 0;
      if (offset > entry.content.length) {
        throw new Error(
          `Offset ${offset} is past the end of "${entry.slug}" ` +
            `(${entry.content.length} characters). Use a nextOffset from a ` +
            "previous getDoc result, or omit offset to read from the start.",
        );
      }
      const base = {
        slug: entry.slug,
        title: entry.title,
        ...(entry.description ? { description: entry.description } : {}),
        offset,
        totalChars: entry.content.length,
        truncated: entry.truncated,
      };
      // Measure with a nextOffset present (the larger shape) so the final
      // result is never over budget whichever shape it ends up as.
      const { chunk, end } = cutDocChunk({
        content: entry.content,
        offset,
        maxChars: GET_DOC_RESULT_MAX_CHARS,
        measure: (candidate) =>
          JSON.stringify({
            ...base,
            content: candidate,
            nextOffset: entry.content.length,
          }).length,
      });
      return {
        ...base,
        content: chunk,
        ...(end < entry.content.length ? { nextOffset: end } : {}),
      };
    },
  };
}

/**
 * Builds both docs-grounding tools (the Phase 1 registration unit). Returns the
 * erased `RegisteredAiTool` form so callers can iterate + register uniformly
 * (the two tools have different input/output shapes).
 */
export function createDocsTools({
  index = DOCS_INDEX,
}: {
  index?: readonly DocsIndexEntry[];
} = {}): RegisteredAiTool[] {
  return [
    createListDocsTool({ index }),
    createSearchDocsTool({ index }),
    createGetDocTool({ index }),
  ];
}
