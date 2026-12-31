import { z } from "zod";

/**
 * One place a secret is referenced (`${{ secrets.NAME }}`), reported by the
 * plugin that owns the referencing object. NEVER carries a value.
 */
export const secretReferenceSchema = z.object({
  secretName: z.string(),
  /** Contributing source, e.g. "healthcheck", "automation", "gitops". */
  sourceId: z.string(),
  /** Human kind label, e.g. "Check", "Automation", "Integration". */
  kindLabel: z.string(),
  /** Qualified resource type of the referencing object. */
  objectType: z.string(),
  objectId: z.string(),
  objectName: z.string(),
  /** App path of the referencing object, when it has a page. */
  href: z.string().optional(),
  /** Where in the object's config the reference sits (never a value). */
  fieldPath: z.string().optional(),
});
export type SecretReference = z.infer<typeof secretReferenceSchema>;

export const secretUsageSchema = z.object({
  /** References the caller may see. */
  references: z.array(secretReferenceSchema),
  /**
   * Per secret name: how many references live in objects the caller may NOT
   * read. Counted, never named. A secret with only hidden references is still
   * in use and must not be treated as "not used".
   */
  hiddenCounts: z.record(z.string(), z.number().int().nonnegative()),
  /** Sources that failed or that the caller cannot read at all. */
  inaccessibleSources: z.array(z.string()),
});
export type SecretUsage = z.infer<typeof secretUsageSchema>;

/** Total number of references (visible + hidden) to `secretName`. */
export function countSecretReferences({
  usage,
  secretName,
}: {
  usage: SecretUsage;
  secretName: string;
}): number {
  const visible = usage.references.filter(
    (r) => r.secretName === secretName,
  ).length;
  return visible + (usage.hiddenCounts[secretName] ?? 0);
}
