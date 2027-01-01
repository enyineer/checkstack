import { LIBRARY_EXPORT, type PackageApi } from "./extract";

export interface ApiChange {
  packageName: string;
  entry: string;
  name: string;
  kind: "removed" | "changed" | "entry-removed";
  before?: string;
  after?: string;
}

/**
 * Reports up to 1.0.0 copied the whole declaration of a library's export. The
 * same export is now one line, which is not a change of the API. Such a copy
 * starts with the kind and the name of the export.
 */
function isSameLibraryExport({
  before,
  after,
}: {
  before: string;
  after: string;
}): boolean {
  if (!after.startsWith(LIBRARY_EXPORT) || before.startsWith(LIBRARY_EXPORT))
    return false;
  const name = after.slice(LIBRARY_EXPORT.length).trim().split(" ")[0];
  return before.split(/[^\w$]+/)[1] === name;
}

/**
 * Compare a package's API against its base. A removed entry point, a removed
 * export and a changed declaration are reported; a NEW export or entry point is
 * additive and never is. (A changed declaration can be additive, e.g. a new
 * optional field; the report cannot tell, so a maintainer reviews each one.)
 */
export function compareApi({
  packageName,
  base,
  current,
}: {
  packageName: string;
  base: PackageApi;
  current: PackageApi;
}): ApiChange[] {
  const changes: ApiChange[] = [];
  for (const [entry, baseExports] of Object.entries(base)) {
    const currentExports = current[entry];
    if (currentExports === undefined) {
      changes.push({ packageName, entry, name: "*", kind: "entry-removed" });
      continue;
    }
    for (const [name, before] of Object.entries(baseExports)) {
      const after = currentExports[name];
      if (after === undefined) {
        changes.push({ packageName, entry, name, kind: "removed", before });
      } else if (after !== before && !isSameLibraryExport({ before, after })) {
        changes.push({ packageName, entry, name, kind: "changed", before, after });
      }
    }
  }
  return changes;
}

const clip = (text = "") =>
  text.length > 240 ? `${text.slice(0, 240)}...` : text;

export function describeChange({ change }: { change: ApiChange }): string {
  const where = `${change.packageName} (${change.entry}) ${change.name}`;
  if (change.kind === "entry-removed") return `${where}: entry point removed`;
  if (change.kind === "removed") return `${where}: export removed`;
  return `${where}: declaration changed\n      before: ${clip(change.before)}\n      after:  ${clip(change.after)}`;
}

/** The packages the given changeset files release as a new major. */
export function packagesReleasedAsMajor({
  changesets,
}: {
  /** Contents of the pending changeset files. */
  changesets: readonly string[];
}): Set<string> {
  const majors = new Set<string>();
  for (const content of changesets) {
    const frontmatter = /^---\n([\s\S]*?)\n---/.exec(content)?.[1] ?? "";
    for (const match of frontmatter.matchAll(/^["']?([^"':\s]+)["']?:\s*major\s*$/gm)) {
      majors.add(match[1]!);
    }
  }
  return majors;
}
