import { z } from "zod";

/**
 * File name of the export surface snapshot shipped at the root of every
 * published `@checkstack/*` package. A plugin's installed host version carries
 * its own snapshot, so `checkstack-scripts compat` compares against exactly the
 * version the plugin was installed with.
 */
export const EXPORT_SNAPSHOT_FILE = "exports-snapshot.json";

/** The primary declaration kind of an exported name. */
export const EXPORT_KINDS = [
  "function",
  "class",
  "const",
  "variable",
  "enum",
  "namespace",
  "interface",
  "type",
  "unknown",
] as const;

export type ExportKind = (typeof EXPORT_KINDS)[number];

/**
 * An export's kind as stored in a snapshot. A value kind that ALSO has a type
 * meaning of the same name (the `export const Foo = z.object()` plus
 * `export type Foo = z.infer<...>` pattern) is stored as `"<kind>+type"`.
 */
export const exportKindSchema = z
  .string()
  .regex(
    new RegExp(String.raw`^(${EXPORT_KINDS.join("|")})(\+type)?$`),
    "export kind must be one of the known kinds, optionally suffixed with +type",
  );

export const entryPointSnapshotSchema = z.record(z.string(), exportKindSchema);

export const exportSnapshotSchema = z.object({
  /** Package name, e.g. `@checkstack/backend-api`. */
  package: z.string(),
  /**
   * Whether the package declares an `exports` map. Without one (only `main`),
   * Node resolves any deep file path, so deep imports cannot be checked.
   */
  hasExportsMap: z.boolean(),
  /** Subpath (`"."`, `"./code-editor"`) -> exported name -> kind. */
  entryPoints: z.record(z.string(), entryPointSnapshotSchema),
  /**
   * Wildcard subpath patterns (`"./src/*"`) of the exports map. Imports that
   * match one are real files, not named surfaces, and are not checked.
   */
  patterns: z.array(z.string()),
});

export type ExportSnapshot = z.infer<typeof exportSnapshotSchema>;

/** Splits a stored kind into its primary kind and whether it has a type meaning. */
export function parseExportKind({ kind }: { kind: string }): {
  primary: ExportKind;
  alsoType: boolean;
} {
  const alsoType = kind.endsWith("+type");
  const primary = (alsoType ? kind.slice(0, -"+type".length) : kind) as ExportKind;
  return { primary, alsoType };
}

/** Whether the export exists in the VALUE space (usable without `import type`). */
export function isValueExport({ kind }: { kind: string }): boolean {
  const { primary } = parseExportKind({ kind });
  return primary !== "interface" && primary !== "type";
}
