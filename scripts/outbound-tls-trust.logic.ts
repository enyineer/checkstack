/**
 * Detects backend code that constructs TLS options for a connection it opens
 * itself (so the global `fetch` trust wrapper does not cover it) without
 * consulting the outbound trust resolver (`resolveOutboundCa` /
 * `resolveOutboundCaIf` from `@checkstack/backend-api`).
 *
 * Signatures (any one marks a file as building TLS options):
 * - `tlsOptions` (LDAP, `ldapts`)
 * - `ssl: {` (`pg`, `mysql2`)
 * - `tls.connect(` (raw sockets)
 * - `tls: {` / `tls: ` followed by `{` (nodemailer, ioredis, fetch `tls` init)
 * - `createSecureContext(`, `credentials.createSsl(` (gRPC)
 */

const TLS_CONSTRUCTION = [
  /\btlsOptions\b/,
  /\bssl:\s*\{/,
  /\btls\.connect\(/,
  /\btls:\s*\{/,
  /\bcreateSecureContext\(/,
  /\bcredentials\.createSsl\(/,
];

const RESOLVER_REFERENCE = /\bresolveOutboundCa(If)?\b/;

/** Strip line and block comments so prose about TLS does not match. */
function stripComments({ source }: { source: string }): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

/** Files that build TLS options but never reference the outbound resolver. */
export function findUntrustedTlsConstruction({
  files,
}: {
  files: Array<{ file: string; source: string }>;
}): string[] {
  return files
    .filter(({ source }) => {
      const code = stripComments({ source });
      return (
        TLS_CONSTRUCTION.some((pattern) => pattern.test(code)) &&
        !RESOLVER_REFERENCE.test(code)
      );
    })
    .map(({ file }) => file)
    .toSorted();
}
