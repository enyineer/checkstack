import type { Plugin, Rollup } from "vite";
// Relative (not `@checkstack/auth-frontend/...`): Vite's config loader leaves
// bare workspace specifiers un-transpiled. The module is dependency-free.
import { buildSessionPrefetchScript } from "../../../auth-frontend/src/lib/session-prefetch";

/**
 * Boot hints for the ADMIN app, injected into the built `index.html`:
 *
 * 1. `<link rel="modulepreload">` for the App chunk's static import closure.
 *    Without them the browser discovers App only after the entry, Module
 *    Federation's runtime and its shared chunks have each loaded in turn (about
 *    eight serial round trips before the plugin burst starts); with them, those
 *    files download in parallel with the entry chain.
 * 2. The `/api/auth/get-session` prefetch script (see
 *    `auth-frontend/src/lib/session-prefetch.ts`), so the session is requested
 *    at parse time instead of queued behind the plugin module fetches.
 *
 * Placement: at the END of `<body>`. The preload scanner still sees them
 * immediately, but they come after the stylesheet, font preloads and boot-shell
 * style in `<head>`, so they do not delay first paint (measured: putting them
 * first slipped first paint from 1.4 s to 2.6 s on a slow link).
 *
 * The whole block sits between markers so `copyIndexToPublic` strips it from
 * `public.html`: a status page never loads the admin graph or touches the
 * session.
 */
export const ADMIN_HINTS_START = "<!-- checkstack:admin-hints:start -->";
export const ADMIN_HINTS_END = "<!-- checkstack:admin-hints:end -->";

type ChunkLike = { fileName: string; imports: string[]; facadeModuleId?: string | null; isEntry?: boolean; name?: string };

/** The chunk that holds the admin `App` (a dynamic import of the entry). */
function findAppChunk({ chunks }: { chunks: ChunkLike[] }): ChunkLike | undefined {
  return chunks.find(
    (chunk) =>
      !chunk.isEntry &&
      (/[\\/]src[\\/]App\.tsx$/.test(chunk.facadeModuleId ?? "") ||
        chunk.name === "App"),
  );
}

function staticClosure({
  roots,
  byFile,
}: {
  roots: string[];
  byFile: Map<string, ChunkLike>;
}): Set<string> {
  const seen = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const next of byFile.get(file)?.imports ?? []) stack.push(next);
  }
  return seen;
}

/**
 * Files to modulepreload: the App chunk and its static imports, minus what the
 * entry's own closure already preloads (Vite emits those itself).
 */
export function adminPreloadFiles({
  chunks,
}: {
  chunks: ChunkLike[];
}): string[] {
  const app = findAppChunk({ chunks });
  if (!app) return [];
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const entries = chunks.filter((chunk) => chunk.isEntry).map((c) => c.fileName);
  const already = staticClosure({ roots: entries, byFile });
  return [...staticClosure({ roots: [app.fileName], byFile })]
    .filter((file) => !already.has(file))
    .toSorted();
}

export function adminHintsBlock({
  files,
  base,
}: {
  files: readonly string[];
  base: string;
}): string {
  const prefix = base.endsWith("/") ? base : `${base}/`;
  const links = files
    .map((file) => `<link rel="modulepreload" crossorigin href="${prefix}${file}">`)
    .join("\n");
  return [
    ADMIN_HINTS_START,
    `<script>${buildSessionPrefetchScript()}</script>`,
    links,
    ADMIN_HINTS_END,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Remove the admin hint block (used for the public copy of the HTML). */
export function stripAdminHints({ html }: { html: string }): string {
  const start = html.indexOf(ADMIN_HINTS_START);
  const end = html.indexOf(ADMIN_HINTS_END);
  if (start === -1 || end === -1 || end < start) return html;
  return html.slice(0, start) + html.slice(end + ADMIN_HINTS_END.length).replace(/^\n/, "");
}

export function bootHintsPlugin(): Plugin {
  let base = "/";
  return {
    name: "checkstack:boot-hints",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (!ctx.bundle) return;
        const chunks = Object.values(ctx.bundle as Rollup.OutputBundle).filter(
          (output) => output.type === "chunk",
        ) as unknown as ChunkLike[];
        const block = adminHintsBlock({ files: adminPreloadFiles({ chunks }), base });
        return html.includes("</body>")
          ? html.replace("</body>", `${block}\n</body>`)
          : `${html}\n${block}`;
      },
    },
  };
}
