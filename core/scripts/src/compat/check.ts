import { isValueExport, type ExportSnapshot } from "../export-snapshot/schema";
import { splitSpecifier, type ImportUse } from "./scan-imports";

export type FindingCode =
  | "missing-export"
  | "missing-entry-point"
  | "kind-mismatch"
  | "no-snapshot";

export interface CompatFinding {
  severity: "error" | "warning";
  code: FindingCode;
  /** Host package, e.g. `@checkstack/backend-api`. */
  packageName: string;
  /** The specifier as written in the source. */
  specifier: string;
  /** The missing / mismatched export name, when the finding is about one. */
  name?: string;
  file: string;
  line: number;
  column: number;
  message: string;
}

export interface CompatResult {
  findings: CompatFinding[];
  /** Number of imported names (named, default, namespace members) verified. */
  checkedNames: number;
  /** Host packages the imports resolved to, with whether a snapshot was found. */
  packages: { packageName: string; hasSnapshot: boolean }[];
}

function matchesPattern({
  pattern,
  subpath,
}: {
  pattern: string;
  subpath: string;
}): boolean {
  const escaped = pattern
    .split("*")
    .map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`))
    .join(".+");
  return new RegExp(`^${escaped}$`).test(subpath);
}

/**
 * Checks a plugin's `@checkstack/*` imports against host export snapshots.
 *
 * Errors: a named / default / namespace-member import the host no longer
 * exports, and a subpath entry point the host no longer exposes. Warnings: a
 * host package without a snapshot (not installed, or a release that predates
 * snapshots) and a `ns.Name` value access of a name the host exports only as a
 * type (a plain named import of a type is legal without `import type`, so it
 * is not flagged). `strict` promotes the missing-snapshot warning to an error.
 *
 * Imports of packages in `ownPackages` (the plugin's sibling packages) are not
 * host imports and are skipped. Deep imports into a package without an
 * `exports` map, or matching a wildcard subpath, resolve to plain files and are
 * not checked.
 */
export function checkCompat({
  imports,
  snapshots,
  ownPackages = new Set<string>(),
  strict = false,
}: {
  imports: ImportUse[];
  snapshots: ReadonlyMap<string, ExportSnapshot>;
  ownPackages?: ReadonlySet<string>;
  strict?: boolean;
}): CompatResult {
  const findings: CompatFinding[] = [];
  const reportedNoSnapshot = new Set<string>();
  const seenPackages = new Map<string, boolean>();
  let checkedNames = 0;

  for (const use of imports) {
    const { packageName, subpath } = splitSpecifier({ specifier: use.specifier });
    if (ownPackages.has(packageName)) continue;

    const snapshot = snapshots.get(packageName);
    seenPackages.set(packageName, snapshot !== undefined);
    const base = { packageName, specifier: use.specifier, file: use.file };

    if (!snapshot) {
      if (!reportedNoSnapshot.has(packageName)) {
        reportedNoSnapshot.add(packageName);
        findings.push({
          ...base,
          severity: strict ? "error" : "warning",
          code: "no-snapshot",
          line: use.line,
          column: use.column,
          message:
            `no export snapshot for ${packageName} (not installed, or a release ` +
            "that predates exports-snapshot.json); its imports were not checked",
        });
      }
      continue;
    }

    const entry = snapshot.entryPoints[subpath];
    if (!entry) {
      const unchecked =
        !snapshot.hasExportsMap ||
        snapshot.patterns.some((pattern) => matchesPattern({ pattern, subpath }));
      if (!unchecked) {
        findings.push({
          ...base,
          severity: "error",
          code: "missing-entry-point",
          line: use.line,
          column: use.column,
          message: `${packageName} no longer exposes the entry point "${subpath}"`,
        });
      }
      continue;
    }

    const wanted = [
      ...use.names.map((item) => ({ ...item, viaNamespace: false })),
      ...use.namespaceMembers.map((item) => ({ ...item, viaNamespace: true })),
    ];
    for (const item of wanted) {
      checkedNames++;
      const kind = entry[item.name];
      const where = { line: item.line, column: item.column };
      if (kind === undefined) {
        findings.push({
          ...base,
          ...where,
          severity: "error",
          code: "missing-export",
          name: item.name,
          message: `${packageName}${subpath === "." ? "" : subpath.slice(1)} does not export "${item.name}"`,
        });
      } else if (item.viaNamespace && !item.typeOnly && !isValueExport({ kind })) {
        findings.push({
          ...base,
          ...where,
          severity: "warning",
          code: "kind-mismatch",
          name: item.name,
          message:
            `"${item.name}" is exported by ${packageName} only as a type (${kind}) ` +
            "but is accessed as a value",
        });
      }
    }
  }

  return {
    findings,
    checkedNames,
    packages: [...seenPackages]
      .map(([packageName, hasSnapshot]) => ({ packageName, hasSnapshot }))
      .toSorted((a, b) => (a.packageName < b.packageName ? -1 : 1)),
  };
}
