/**
 * Pure detector for "a backend downloads an artifact with its own HTTP call".
 *
 * Every download of a file from the public internet (a model, an engine, a
 * tarball) goes through the outbound network service (`outboundNetworkRef`
 * from `@checkstack/outbound-proxy-backend-api`): mirror rules, proxy, trusted
 * certificates, retries, resume and SHA-256 verification live there, and a
 * corporate install depends on them. A backend that fetches a file itself
 * silently bypasses all of it.
 *
 * Signature of a raw artifact download, all three in one non-test source file:
 *  1. an HTTP call: `fetch`, `createExternalFetch`, `createGuardedFetch`, an
 *     injected `fetchFn` / `fetchImpl`, `http(s).get/request`;
 *  2. the response body read as bytes or a stream: `.arrayBuffer()`, a
 *     `response.body`, an `AsyncIterable` body;
 *  3. an artifact marker: a file sink (`createWriteStream`, `Bun.write`,
 *     `writeFile`, `pipeTo`, `pipeline`, `Readable.fromWeb`), a SHA-256 hasher,
 *     or a tarball / archive name.
 * API clients that read `.json()` / `.text()` never match.
 */

const HTTP_CALL =
  /\b(fetch|createExternalFetch|createGuardedFetch|fetchFn|fetchImpl|externalFetch|guardedFetch)\b|\bhttps?\.(get|request)\(/;
const BODY_AS_BYTES =
  /\b\w*[rR]esp(?:onse)?\.body\b|\.arrayBuffer\(\)|\bbody\s+as\s+unknown\s+as\s+AsyncIterable/;
const ARTIFACT_MARKER =
  /\bcreateWriteStream\(|\bBun\.write\(|\bwriteFile(?:Sync)?\(|\.pipeTo\(|\bpipeline\(|\bReadable\.fromWeb\(|\btarball\b|createHash\(\s*["']sha256|CryptoHasher\(\s*["']sha256|\.(?:tgz|tar\.gz|zip|gguf)\b/i;

/** Remove comments so a doc line cannot trigger or hide a finding. */
export function stripComments({ source }: { source: string }): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

/** True when the source downloads an artifact with its own HTTP call. */
export function isRawArtifactDownload({ source }: { source: string }): boolean {
  const code = stripComments({ source });
  return (
    HTTP_CALL.test(code) &&
    BODY_AS_BYTES.test(code) &&
    ARTIFACT_MARKER.test(code)
  );
}

/** Whether a source uses the outbound network service (so a download is covered). */
export function usesOutboundNetworkService({
  source,
}: {
  source: string;
}): boolean {
  return /\boutboundNetworkRef\b/.test(stripComments({ source }));
}

/**
 * The files that download an artifact by themselves, minus the ones that go
 * through the service. Pure: the caller supplies `{ file, source }` pairs.
 */
export function findRawArtifactDownloads({
  files,
}: {
  files: ReadonlyArray<{ file: string; source: string }>;
}): string[] {
  return files
    .filter(
      ({ source }) =>
        isRawArtifactDownload({ source }) &&
        !usesOutboundNetworkService({ source }),
    )
    .map(({ file }) => file)
    .toSorted();
}
