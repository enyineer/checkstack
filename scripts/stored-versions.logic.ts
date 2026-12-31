/**
 * What a source file or a migration says about stored versions, for
 * `stored-versions.test.ts`.
 */

/** The versions a file that declares a stored shape names, sorted. */
export function storedVersionsOf({ source }: { source: string }): number[] {
  if (!/new Versioned\b|configVersion\b|_VERSION\s*=/.test(source)) return [];
  const found = source.matchAll(/^(?![ \t]*(?:\*|\/\/)).*?(?:\bversion:|configVersion[:=]|_VERSION\s*=)\s*(\d+)\b/gm);
  return [...found].map((match) => Number(match[1])).toSorted((a, b) => a - b);
}

/** Whether a migration changes JSON that is already stored. */
export function rewritesStoredJson({ sql }: { sql: string }): boolean {
  const statements = sql.replaceAll(/--[^\n]*/g, "");
  return /\bUPDATE\b/i.test(statements) && /jsonb?_|::jsonb?\b/i.test(statements);
}
