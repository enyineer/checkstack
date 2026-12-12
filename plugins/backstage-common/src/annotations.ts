/**
 * The Backstage annotation names Checkstack reads from a catalog entity.
 *
 * These strings are the frozen interface between a Backstage catalog and
 * Checkstack: a catalog module reads them (no external call, per Backstage's
 * processor rules), and Checkstack's link resolution and import provider act on
 * them. Never rename them without a migration; they are persisted in catalogs.
 */

/** Points an entity at the Checkstack system it belongs to. */
export const BACKSTAGE_ANNOTATION_SYSTEM_ID = "checkstack.dev/system-id";

/** Marks an entity Checkstack should import as a system it owns. */
export const BACKSTAGE_ANNOTATION_IMPORT = "checkstack.dev/import";

/** Every Checkstack annotation, keyed by its role. */
export const BACKSTAGE_ANNOTATIONS = {
  /** The Checkstack system id an entity is linked to. */
  systemId: BACKSTAGE_ANNOTATION_SYSTEM_ID,
  /** `"true"` to have Checkstack import the entity as a system. */
  import: BACKSTAGE_ANNOTATION_IMPORT,
} as const;

export type BackstageAnnotationName =
  (typeof BACKSTAGE_ANNOTATIONS)[keyof typeof BACKSTAGE_ANNOTATIONS];

/**
 * Whether an `checkstack.dev/import` annotation value means "import me".
 * Backstage annotations are strings; only the exact value `"true"` opts in, so
 * a typo never silently imports an entity.
 */
export function isImportAnnotationEnabled({ value }: { value: string | undefined }): boolean {
  return value?.trim().toLowerCase() === "true";
}
