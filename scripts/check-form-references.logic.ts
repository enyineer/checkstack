/**
 * Static extraction of form-field references (critic-3 guard 5): the resource
 * types, options lists and field kinds a config schema points at, so the guard
 * can prove each resolves to something registered instead of failing at
 * runtime with "resolver not found".
 */

export type FormReferenceKind =
  | "resolver-literal"
  | "resolver-ref"
  | "resource"
  | "field-kind";

export interface FormReference {
  kind: FormReferenceKind;
  /** A literal id (`resolver-literal`) or a dotted export path otherwise. */
  value: string;
  /** `file:line` of the reference. */
  at: string;
}

const PATH = String.raw`([A-Za-z_$][\w$]*(?:\.[\w$]+)*)`;

const PATTERNS: Array<{ kind: FormReferenceKind; regex: RegExp }> = [
  { kind: "resolver-literal", regex: /"x-options-resolver":\s*"([^"]+)"/g },
  {
    kind: "resolver-ref",
    regex: new RegExp(String.raw`"x-options-resolver":\s*${PATH}\.id\b`, "g"),
  },
  {
    kind: "resolver-ref",
    regex: new RegExp(String.raw`\bfield\.options\(\s*${PATH}\s*[,)]`, "g"),
  },
  {
    kind: "resource",
    regex: new RegExp(String.raw`"x-resource":\s*\{\s*type:\s*${PATH}\s*[,}]`, "g"),
  },
  {
    kind: "resource",
    regex: new RegExp(String.raw`\bfield\.resource\(\{\s*type:\s*${PATH}\s*[,}]`, "g"),
  },
  {
    kind: "field-kind",
    regex: new RegExp(String.raw`"x-field-kind":\s*${PATH}\.id\b`, "g"),
  },
  {
    kind: "field-kind",
    regex: new RegExp(String.raw`\bfield\.custom\(\s*${PATH}\s*[,)]`, "g"),
  },
];

/** Every form reference in one source file (comments included as written). */
export function extractFormReferences({
  file,
  source,
}: {
  file: string;
  source: string;
}): FormReference[] {
  const references: FormReference[] = [];
  for (const { kind, regex } of PATTERNS) {
    for (const match of source.matchAll(regex)) {
      const line = source.slice(0, match.index).split("\n").length;
      // A JSDoc/line comment mention is documentation, not a reference.
      const lineText = source.split("\n")[line - 1]?.trimStart() ?? "";
      if (lineText.startsWith("*") || lineText.startsWith("//")) continue;
      references.push({ kind, value: match[1], at: `${file}:${line}` });
    }
  }
  return references;
}

/** Read a dotted path (`catalogResourceTypes.system`) from a module namespace. */
export function readExportPath({
  exports,
  path,
}: {
  exports: ReadonlyMap<string, unknown>;
  path: string;
}): unknown {
  const [head, ...rest] = path.split(".");
  let current: unknown = exports.get(head);
  for (const segment of rest) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}
