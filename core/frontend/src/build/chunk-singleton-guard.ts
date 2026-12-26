import type { Plugin } from "vite";
// Relative: Vite's config loader leaves bare workspace specifiers un-transpiled.
import { isContentHashedFileName } from "../../../common/src/content-hashed-file";

/**
 * Build-time guard for Rolldown's `experimentalInlineCommonChunks`.
 *
 * Inlining prints a small shared module into EVERY chunk that needs it instead
 * of keeping one shared chunk. That is harmless for pure helpers, but a module
 * that owns state (a React context, a registry, a query client, the React
 * runtime itself) would be evaluated once per copy, silently splitting the
 * singleton: providers mounted in one copy would be invisible to consumers in
 * another ("useContext is null", empty registries).
 *
 * The guard fails the build when a module on the singleton list ends up in more
 * than one emitted chunk. A new singleton owner belongs in
 * {@link SINGLETON_MODULE_PATTERNS}; the inliner's `exclude` list (see
 * `INLINE_COMMON_CHUNKS_EXCLUDE`) must cover it too.
 */

/** Module ids (forward-slash normalized) that MUST live in exactly one chunk. */
export const SINGLETON_MODULE_PATTERNS: readonly RegExp[] = [
  // The runtimes every context / hook identity depends on.
  /\/node_modules\/(?:react|react-dom|react-router|scheduler)\//,
  /\/node_modules\/@tanstack\/(?:react-query|query-core)\//,
  /\/node_modules\/@orpc\/(?:client|shared|openapi-client)\//,
  // Framework contexts, plugin registry, API registry, oRPC client factory.
  /\/core\/frontend-api\/src\/(?!.*\.test\.)/,
  // @checkstack/ui providers and the registered (globalThis-keyed) context.
  /\/core\/ui\/src\/(?:.*(?:Provider|provider|[cC]ontext).*|components\/portalContainer)\.tsx?$/,
];

/**
 * The same set for Rolldown's inliner `exclude`: a common chunk containing any
 * of these stays a real shared chunk instead of being copied.
 */
export const INLINE_COMMON_CHUNKS_EXCLUDE: readonly RegExp[] = [
  ...SINGLETON_MODULE_PATTERNS,
  // Module Federation's runtime and share-scope shims are singletons too.
  /@module-federation\//,
  /\/__mf__|virtual:mf|\bloadShare\b|\bmf-[a-z-]*virtual/i,
];

export interface DuplicatedModule {
  id: string;
  chunks: string[];
}

/**
 * Singleton-pattern modules present in more than one chunk of a bundle.
 * `chunkModules` maps a chunk file name to the module ids it contains.
 */
export function findDuplicatedSingletons({
  chunkModules,
  patterns = SINGLETON_MODULE_PATTERNS,
}: {
  chunkModules: Readonly<Record<string, readonly string[]>>;
  patterns?: readonly RegExp[];
}): DuplicatedModule[] {
  const byModule = new Map<string, string[]>();
  for (const [chunk, ids] of Object.entries(chunkModules)) {
    for (const rawId of ids) {
      const id = rawId.replaceAll("\\", "/");
      if (!patterns.some((pattern) => pattern.test(id))) continue;
      byModule.set(id, [...(byModule.get(id) ?? []), chunk]);
    }
  }
  return [...byModule.entries()]
    .filter(([, chunks]) => chunks.length > 1)
    .map(([id, chunks]) => ({ id, chunks }))
    .toSorted((a, b) => a.id.localeCompare(b.id));
}

/**
 * Files emitted under `assets/` whose name carries no content hash. The backend
 * caches everything under `/assets/` that looks hashed as `immutable` for a
 * year, so an un-hashed emitted file would either be revalidated forever (slow)
 * or, worse, go stale; the build refuses to emit one.
 */
export function findUnhashedAssets({
  fileNames,
}: {
  fileNames: readonly string[];
}): string[] {
  return fileNames
    .filter((name) => name.startsWith("assets/"))
    .filter((name) => !isContentHashedFileName({ fileName: name.split("/").at(-1)! }))
    .toSorted();
}

export function chunkSingletonGuardPlugin(): Plugin {
  return {
    name: "checkstack:chunk-singleton-guard",
    apply: "build",
    generateBundle(_options, bundle) {
      const unhashed = findUnhashedAssets({ fileNames: Object.keys(bundle) });
      if (unhashed.length > 0) {
        this.error(
          `Un-hashed file(s) emitted under assets/ (the server caches /assets/* as immutable): ${unhashed.join(", ")}. ` +
            `Keep Vite's default hashed assetFileNames/chunkFileNames.`,
        );
      }
      const chunkModules: Record<string, string[]> = {};
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type === "chunk") {
          chunkModules[fileName] = Object.keys(output.modules);
        }
      }
      const duplicated = findDuplicatedSingletons({ chunkModules });
      if (duplicated.length > 0) {
        const lines = duplicated
          .slice(0, 20)
          .map((d) => `  ${d.id}\n    in: ${d.chunks.join(", ")}`);
        this.error(
          `Singleton module(s) were duplicated across chunks (inlined common chunks?). ` +
            `Add them to INLINE_COMMON_CHUNKS_EXCLUDE in core/frontend/src/build/chunk-singleton-guard.ts:\n${lines.join("\n")}`,
        );
      }
    },
  };
}
