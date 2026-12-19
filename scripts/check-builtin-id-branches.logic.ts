/**
 * Guard 4 (critic-3 section 5): frontend code must not branch over a plugin
 * registry's built-in ids (`BUILTIN_WIDGET_IDS`, `BUILTIN_VISUALIZATION_IDS`,
 * ...) to pick a part's default config or its editor. A `switch` with
 * `case BUILTIN_X_IDS.y:` or a comparison `type === BUILTIN_X_IDS.y` is a
 * hand-written table that a part contributed by any other plugin never joins
 * and that drifts from the part's schema. Defaults come from the part's own
 * schema (`schema.parse({})`), editors from the schema and from contributed
 * editor slots, behaviour differences from the part's declared metadata.
 *
 * Keying a renderer map by a built-in id (`{ [BUILTIN_X_IDS.y]: Renderer }`)
 * or naming one as a value (`suggest(...) ?? BUILTIN_X_IDS.text`) is not a
 * branch and is allowed.
 */

/** A registry's built-in id constant: `BUILTIN_<NAME>_IDS.<key>`. */
const BUILTIN_ID = String.raw`\bBUILTIN_[A-Z0-9_]*_IDS(?:\.[A-Za-z0-9_$]+|\[[^\]]+\])`;

const PATTERNS: ReadonlyArray<{ kind: string; regex: RegExp }> = [
  { kind: "case", regex: new RegExp(String.raw`\bcase\s+${BUILTIN_ID}`) },
  {
    kind: "comparison",
    regex: new RegExp(String.raw`(?:[!=]==?)\s*${BUILTIN_ID}|${BUILTIN_ID}\s*[!=]==?(?!>)`),
  },
];

export interface BuiltinIdBranch {
  line: number;
  kind: string;
  text: string;
}

/** Blank out comments, keeping line numbers. */
function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:])\/\/[^\n]*/g, (_match, prefix: string) => prefix);
}

/** Every branch over a built-in id in one source file. */
export function findBuiltinIdBranches({ source }: { source: string }): BuiltinIdBranch[] {
  const findings: BuiltinIdBranch[] = [];
  for (const [index, line] of stripComments(source).split("\n").entries()) {
    for (const { kind, regex } of PATTERNS) {
      if (regex.test(line)) {
        findings.push({ line: index + 1, kind, text: line.trim() });
        break;
      }
    }
  }
  return findings;
}
