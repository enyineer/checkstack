/**
 * PURE logic of the "every read is gated" guard.
 *
 * Every frontend read goes through the gate-fused `useGatedQuery` (or
 * `useAllPagesQuery` / `useGatedCustomQuery`, built on it): the verdict comes
 * from the procedure's contract, the call never fires for a caller who may not
 * make it, and the result is a `GatedRead` whose data exists only when ready.
 * A plugin client has no plain `useQuery` (a type error), so what is left to
 * catch is a way around it:
 *
 * - importing TanStack's own `useQuery` / `useQueries` / `useSuspenseQuery` /
 *   `useInfiniteQuery` / `useSuspenseQueries` into a frontend (a hand-rolled
 *   read with a `queryFn` calling `client.x.call(...)`);
 * - `useAccessFactQuery`, the ungated read reserved for the access machinery,
 *   on anything but the caller's own access facts (`ACCESS_FACT_PROCEDURES` of
 *   the AuthApi client).
 */

export interface UngatedRead {
  file: string;
  line: number;
  reason: string;
}

const TANSTACK_READS = new Set([
  "useQuery",
  "useQueries",
  "useSuspenseQuery",
  "useSuspenseQueries",
  "useInfiniteQuery",
  "useSuspenseInfiniteQuery",
]);

function lineOf({ source, index }: { source: string; index: number }): number {
  return source.slice(0, index).split("\n").length;
}

/** Every ungated read in ONE frontend source file. */
export function findUngatedReads({
  file,
  source,
  accessFacts,
}: {
  file: string;
  source: string;
  /** Procedure names of the AuthApi client that are access facts. */
  accessFacts: readonly string[];
}): UngatedRead[] {
  const found: UngatedRead[] = [];
  const imports =
    /import\s*(?:type\s+)?\{([^}]*)\}\s*from\s*["'](@tanstack\/react-query|@checkstack\/frontend-api)["']/g;
  for (const match of source.matchAll(imports)) {
    if (/^import\s+type\b/.test(match[0])) continue;
    const names = match[1]!
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "" && !part.startsWith("type "))
      .map((part) => part.split(" as ")[0]!.trim());
    for (const name of names) {
      if (TANSTACK_READS.has(name)) {
        found.push({
          file,
          line: lineOf({ source, index: match.index! }),
          reason: `imports the ungated \`${name}\` from ${match[2]}; read through a plugin client's \`useGatedQuery\` (or \`useGatedCustomQuery\`)`,
        });
      }
    }
  }
  const authClients = new Set<string>();
  for (const match of source.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*usePluginClient\(\s*AuthApi\s*\)/g)) {
    authClients.add(match[1]!);
  }
  const facts = new Set(accessFacts);
  for (const match of source.matchAll(/\b(\w+)\.(\w+)\.useAccessFactQuery\(/g)) {
    const [, client, procedure] = match;
    if (authClients.has(client!) && facts.has(procedure!)) continue;
    found.push({
      file,
      line: lineOf({ source, index: match.index! }),
      reason: `\`${client}.${procedure}.useAccessFactQuery\` is reserved for the caller's own access facts (ACCESS_FACT_PROCEDURES of AuthApi); use \`useGatedQuery\``,
    });
  }
  return found;
}
