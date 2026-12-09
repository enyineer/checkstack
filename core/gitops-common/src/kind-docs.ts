import { z } from "zod";

/**
 * Self-describing documentation of a GitOps kind. The owning plugin attaches
 * it to the kind definition (`registerKind({ ..., docs })`) so the Kind
 * registry page, the docs, the JSON Schema endpoint and the AI tools all read
 * ONE definition. Examples are validated against the kind's real schema in
 * each plugin's tests.
 */

/** One example manifest. */
export const kindExampleSchema = z.object({
  title: z.string().min(1).describe("Short title of the example."),
  description: z
    .string()
    .optional()
    .describe("What the example demonstrates (markdown)."),
  yaml: z
    .string()
    .min(1)
    .describe("A complete manifest document (one or more YAML documents)."),
});
export type KindExample = z.infer<typeof kindExampleSchema>;

/** A field that points at another GitOps-managed object. */
export const kindReferenceSchema = z.object({
  field: z
    .string()
    .min(1)
    .describe("Path of the field in the manifest, for example spec.systemRef."),
  kind: z
    .string()
    .min(1)
    .describe("Kind of the object the field points at, for example System."),
  description: z.string().describe("How the reference is resolved and what it is used for."),
});
export type KindReference = z.infer<typeof kindReferenceSchema>;

/** Why a kind or extension is being phased out. */
export const kindDeprecationSchema = z.object({
  since: z.string().min(1).describe("Release the kind was deprecated in."),
  use: z.string().optional().describe("What to use instead."),
  message: z.string().optional().describe("Migration hint."),
});
export type KindDeprecation = z.infer<typeof kindDeprecationSchema>;

/** What happens to the object on apply. Every part is markdown. */
export const kindApplyDocsSchema = z.object({
  create: z.string().optional().describe("What the first sync of a new manifest does."),
  update: z.string().optional().describe("What a changed manifest does."),
  delete: z
    .string()
    .optional()
    .describe("What removing the manifest does (depends on the provider deletion policy)."),
});
export type KindApplyDocs = z.infer<typeof kindApplyDocsSchema>;

/** Documentation a plugin provides for a kind. */
export const kindDocsSchema = z.object({
  summary: z
    .string()
    .min(1)
    .describe("One sentence: what the kind represents."),
  description: z
    .string()
    .min(1)
    .describe("What the kind represents and how it relates to the rest of the platform (markdown)."),
  whenToUse: z
    .string()
    .optional()
    .describe("When to declare this kind, and when not to (markdown)."),
  examples: z
    .array(kindExampleSchema)
    .min(1)
    .describe("Complete, valid manifests. The first one is the canonical full example."),
  minimalExample: z
    .string()
    .min(1)
    .describe("The smallest valid manifest of the kind."),
  references: z
    .array(kindReferenceSchema)
    .optional()
    .describe("Fields that reference other kinds, and how they resolve."),
  dependsOn: z
    .array(z.string())
    .optional()
    .describe("Kinds that must exist (synced earlier or in the same sync) first."),
  secrets: z
    .string()
    .optional()
    .describe("How secrets are referenced in this kind (markdown)."),
  onApply: kindApplyDocsSchema.optional(),
  notes: z
    .array(z.string())
    .optional()
    .describe("Gotchas worth knowing before writing the file (markdown, one per item)."),
  deprecated: kindDeprecationSchema.optional(),
});
export type KindDocs = z.infer<typeof kindDocsSchema>;

/** Documentation a plugin provides for a kind extension (a namespace under `spec`). */
export const kindExtensionDocsSchema = z.object({
  summary: z.string().min(1).describe("One sentence: what the extension adds."),
  description: z.string().min(1).describe("What the extension does on apply (markdown)."),
  example: z
    .string()
    .min(1)
    .describe(
      "A complete manifest of the extended kind that uses the extension namespace.",
    ),
  references: z.array(kindReferenceSchema).optional(),
  notes: z.array(z.string()).optional(),
  deprecated: kindDeprecationSchema.optional(),
});
export type KindExtensionDocs = z.infer<typeof kindExtensionDocsSchema>;

/** The plugin that owns a kind, for grouping in the registry. */
export const kindPluginSchema = z.object({
  id: z.string().describe("Plugin id, for example catalog."),
  title: z.string().describe("Plugin title, for example Catalog."),
});
export type KindPlugin = z.infer<typeof kindPluginSchema>;

/**
 * Behaviour shared by every kind. Used as the fallback for the parts a kind
 * does not document itself, and rendered on the registry overview.
 */
export const DEFAULT_APPLY_DOCS: Required<KindApplyDocs> = {
  create:
    "The first sync that sees the manifest creates the object and records its provenance (provider, repository, file). The object is then managed from Git.",
  update:
    "A sync updates the object in place when the manifest text changed. An unchanged manifest is skipped. Edits made in the UI are locked while the object is managed from Git.",
  delete:
    "Removing the manifest orphans the object (deletion policy `orphan`, the default) so an operator decides, or deletes it on the next sync (deletion policy `auto`).",
};
