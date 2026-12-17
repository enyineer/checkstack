/**
 * Whether a built file name carries a content hash, e.g. `index-DxQ3k1aB.js`,
 * `Inter.4a8c1f02.woff2` or `remoteEntry-aB3_x9Zq.js`: a `-` or `.` followed by
 * exactly 8 base64url/hex characters (containing a digit or a capital) right
 * before the extension (the length Vite/Rolldown emit; a longer custom hash is
 * merely revalidated, which is safe).
 *
 * The static server caches such files `immutable` for a year, and the frontend
 * build refuses to emit an un-hashed file under `assets/`, so a file that would
 * be cached forever can never change under the same name. A plain lowercase
 * word such as `mf-manifest.json` is deliberately NOT mistaken for a hash.
 */
export function isContentHashedFileName({
  fileName,
}: {
  fileName: string;
}): boolean {
  const dot = fileName.lastIndexOf(".");
  const stem = dot === -1 ? fileName : fileName.slice(0, dot);
  const match = /[-.]([\w-]{8})$/.exec(stem);
  return match !== null && /[0-9A-Z]/.test(match[1]!);
}
