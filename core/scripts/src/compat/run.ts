import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { checkCompat, type CompatFinding } from "./check";
import {
  discoverPluginPackages,
  listSourceFiles,
  loadInstalledSnapshots,
  loadSnapshotsFromDir,
} from "./discover";
import { scanImports, splitSpecifier, type ImportUse } from "./scan-imports";
import type { ExportSnapshot } from "../export-snapshot/schema";

export interface PackageCompatReport {
  name: string;
  /** Package directory relative to the plugin root. */
  relDir: string;
  filesScanned: number;
  checkedNames: number;
  findings: CompatFinding[];
}

export interface CompatReport {
  packages: PackageCompatReport[];
  /** Where host snapshots came from: `installed` packages or an `--against` dir. */
  source: string;
  invalidSnapshots: { file: string; reason: string }[];
  errors: number;
  warnings: number;
}

/**
 * Scans the plugin at `rootDir` (single- or multi-package) for `@checkstack/*`
 * imports and checks them against the host export snapshots: those installed in
 * `node_modules`, or the ones found under `against`.
 */
export function runCompat({
  rootDir,
  against,
  strict = false,
}: {
  rootDir: string;
  against?: string;
  strict?: boolean;
}): CompatReport {
  const pluginPackages = discoverPluginPackages({ rootDir });
  const ownPackages = new Set(pluginPackages.map((pkg) => pkg.name));

  const importsByPackage = pluginPackages.map((pkg) => {
    const files = listSourceFiles({ dir: pkg.dir });
    const imports: ImportUse[] = files.flatMap((file) =>
      scanImports({
        file: path.relative(rootDir, file),
        sourceText: readFileSync(file, "utf8"),
      }),
    );
    return { pkg, files, imports };
  });

  const hostNames = [
    ...new Set(
      importsByPackage.flatMap(({ imports }) =>
        imports.map(({ specifier }) => splitSpecifier({ specifier }).packageName),
      ),
    ),
  ].filter((name) => !ownPackages.has(name));

  // Which host snapshots each plugin package is checked against. An installed
  // host package is resolved from the IMPORTING package's directory upwards,
  // like TypeScript and Bun resolve it: an isolated install links
  // `@checkstack/*` into each workspace package's own `node_modules`, a hoisted
  // one into the root's.
  let snapshotsFor: (dir: string) => ReadonlyMap<string, ExportSnapshot>;
  const invalidByFile = new Map<string, { file: string; reason: string }>();
  let source: string;
  if (against) {
    const dir = path.resolve(rootDir, against);
    if (!existsSync(dir)) {
      throw new Error(
        `--against ${against}: directory not found. Pass a directory holding the ` +
          "snapshots of the host version to check (a checkout, a node_modules " +
          `folder, or a folder of ${"<package>.json"} files).`,
      );
    }
    const loaded = loadSnapshotsFromDir({ dir });
    for (const invalid of loaded.invalid) invalidByFile.set(invalid.file, invalid);
    snapshotsFor = () => loaded.snapshots;
    source = `snapshots under ${against}`;
  } else {
    snapshotsFor = (dir) => {
      const loaded = loadInstalledSnapshots({ fromDir: dir, packageNames: hostNames });
      for (const invalid of loaded.invalid) invalidByFile.set(invalid.file, invalid);
      return loaded.snapshots;
    };
    source = "installed @checkstack/* packages";
  }

  const packages = importsByPackage.map(({ pkg, files, imports }) => {
    const result = checkCompat({
      imports,
      snapshots: snapshotsFor(pkg.dir),
      ownPackages,
      strict,
    });
    return {
      name: pkg.name,
      relDir: path.relative(rootDir, pkg.dir) || ".",
      filesScanned: files.length,
      checkedNames: result.checkedNames,
      findings: result.findings,
    };
  });
  const invalidSnapshots = [...invalidByFile.values()];

  const all = packages.flatMap((pkg) => pkg.findings);
  return {
    packages,
    source,
    invalidSnapshots,
    errors:
      all.filter((finding) => finding.severity === "error").length +
      invalidSnapshots.length,
    warnings: all.filter((finding) => finding.severity === "warning").length,
  };
}

/** Human-readable report; the CLI prints it and exits 1 when `errors > 0`. */
export function formatCompatReport({ report }: { report: CompatReport }): string {
  const lines: string[] = [`Checking against ${report.source}`];
  for (const pkg of report.packages) {
    lines.push("", `${pkg.name} (${pkg.relDir}): ${pkg.filesScanned} files`);
    if (pkg.findings.length === 0) {
      lines.push(`  ok: ${pkg.checkedNames} imported names present`);
    }
    for (const finding of pkg.findings) {
      lines.push(
        `  ${finding.severity === "error" ? "ERROR" : "warn "} ` +
          `${finding.file}:${finding.line}:${finding.column}  ${finding.message}`,
      );
    }
  }
  for (const invalid of report.invalidSnapshots) {
    lines.push("", `ERROR unreadable snapshot ${invalid.file}: ${invalid.reason}`);
  }
  lines.push(
    "",
    `${report.errors} error(s), ${report.warnings} warning(s) across ` +
      `${report.packages.length} package(s)`,
  );
  return lines.join("\n");
}
