import type { PackageApi } from "./extract";

export interface ApiChange {
  packageName: string;
  entry: string;
  name: string;
  kind: "removed" | "changed" | "entry-removed";
  before?: string;
  after?: string;
}

/**
 * Compare a package's API against its base. A removed entry point, a removed
 * export and a changed declaration are reported; a NEW export or entry point is
 * additive and never is. (A changed declaration can be additive, e.g. a new
 * optional field; the report cannot tell, so a maintainer reviews each one and
 * records it with the `--accept` flag.)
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
      } else if (after !== before) {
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
