/**
 * Well-known un-hashed file stems that happen to END in exactly eight
 * lowercase letters, so the shape alone cannot tell them from a hash:
 * `mf-manifest.json` (Module Federation). Add a stem here ONLY for a file the
 * toolchain always emits un-hashed.
 */
const KNOWN_UNHASHED_TOKENS: ReadonlySet<string> = new Set(["manifest"]);

/**
 * Whether a built file name carries a content hash, e.g. `index-DxQ3k1aB.js`,
 * `IncidentEditorPage-gsnfmvkv.js`, `Inter.4a8c1f02.woff2` or
 * `remoteEntry-aB3_x9Zq.js`: a `-` or `.` followed by exactly 8 base64url
 * characters (`A-Z a-z 0-9 _ -`) right before the extension. That is Vite's and
 * Rolldown's actual `[hash]` format: eight base64url characters drawn at
 * random, so it can be mixed-case, digits only, hex, or - about one in 800
 * chunks - ALL LOWERCASE, which must count too (an earlier "needs a digit or a
 * capital" rule rejected such chunks and intermittently failed the frontend
 * build). A longer custom hash is merely revalidated, which is safe.
 *
 * The static server caches such files `immutable` for a year, and the frontend
 * build refuses to emit an un-hashed file under `assets/`, so a file that would
 * be cached forever can never change under the same name. The only un-hashed
 * names that share the shape are listed in {@link KNOWN_UNHASHED_TOKENS}
 * (`mf-manifest.json`), so they are never mistaken for a hash.
 */
export function isContentHashedFileName({
  fileName,
}: {
  fileName: string;
}): boolean {
  const dot = fileName.lastIndexOf(".");
  const stem = dot === -1 ? fileName : fileName.slice(0, dot);
  const match = /[-.]([\w-]{8})$/.exec(stem);
  return match !== null && !KNOWN_UNHASHED_TOKENS.has(match[1]!);
}
