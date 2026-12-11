/**
 * PURE logic of the "global-only read fired with a plain `useQuery`" guard.
 *
 * A procedure whose rule is global-only (`instanceAccess: { by: "global" }`)
 * answers a caller without that rule with a 403, every time; a type-scoped one
 * (`{ by: "type" }`) does the same to a caller with neither the rule nor any
 * grant of the type. A frontend that
 * reads it with a plain `client.proc.useQuery(...)` and no `enabled` fires that
 * guaranteed 403 for every team-scoped user (team grants, no global rule): the
 * 1.0 browser verification found it for the anomaly feed, environments,
 * provenance locks and the badge data. Read it with `useGatedQuery` (the gate
 * IS the call) or gate it with `enabled`.
 */

export interface GlobalQueryProcedure {
  /** The exported client definition name, e.g. `AnomalyApi`. */
  api: string;
  procedure: string;
}

export interface Offender {
  file: string;
  line: number;
  api: string;
  procedure: string;
}

const escape = (value: string): string => value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/**
 * Plain `useQuery` calls on a global-only procedure in ONE source file, read
 * through a client bound with `usePluginClient(<Api>)`. A call whose argument
 * list mentions `enabled` is the caller's own gate and is accepted.
 */
export function findPlainGlobalQueries({
  file,
  source,
  procedures,
}: {
  file: string;
  source: string;
  procedures: readonly GlobalQueryProcedure[];
}): Offender[] {
  const offenders: Offender[] = [];
  const byApi = new Map<string, Set<string>>();
  for (const { api, procedure } of procedures) {
    const set = byApi.get(api) ?? new Set<string>();
    set.add(procedure);
    byApi.set(api, set);
  }
  const seen = new Set<number>();
  const binding = /\b(?:const|let)\s+(\w+)\s*=\s*usePluginClient\(\s*(\w+)\s*\)/g;
  for (const match of source.matchAll(binding)) {
    const [, client, api] = match;
    const names = byApi.get(api!);
    if (!client || !names) continue;
    const call = new RegExp(String.raw`\b${escape(client)}\.(\w+)\.useQuery\(`, "g");
    for (const hit of source.matchAll(call)) {
      const procedure = hit[1]!;
      // Two bindings of the same client name (one per component) match the
      // same call twice; report each call once.
      if (!names.has(procedure) || seen.has(hit.index!)) continue;
      const args = callArguments({ source, openParen: hit.index! + hit[0].length - 1 });
      if (/\benabled\b/.test(args)) continue;
      seen.add(hit.index!);
      offenders.push({
        file,
        line: source.slice(0, hit.index).split("\n").length,
        api: api!,
        procedure,
      });
    }
  }
  return offenders;
}

/** The text between a call's parentheses (balanced, strings not special-cased). */
export function callArguments({ source, openParen }: { source: string; openParen: number }): string {
  let depth = 0;
  for (let index = openParen; index < source.length; index++) {
    const char = source[index];
    if (char === "(") depth++;
    else if (char === ")") {
      depth--;
      if (depth === 0) return source.slice(openParen + 1, index);
    }
  }
  return source.slice(openParen + 1);
}
