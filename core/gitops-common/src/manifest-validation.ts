import { z } from "zod";

/**
 * Result of validating GitOps manifest text against the live kind registry.
 * Produced by `gitops.validateManifest` (the Validate YAML panel and the AI
 * tool share it). Validation is read-only: it never writes anything.
 */

export const manifestIssueSchema = z.object({
  severity: z
    .enum(["error", "warning"])
    .describe("error: a sync would reject or fail it. warning: a sync accepts it but it is probably a mistake."),
  code: z
    .string()
    .describe("Stable machine-readable code, for example unknown-kind or spec-invalid."),
  path: z
    .string()
    .describe("Where the problem is, for example spec.collectors[0].config.url. Empty for the whole document."),
  message: z.string().describe("What is wrong."),
  fix: z.string().optional().describe("How to fix it."),
  line: z
    .number()
    .int()
    .optional()
    .describe("1-based line in the pasted text where the problem starts."),
});
export type ManifestIssue = z.infer<typeof manifestIssueSchema>;

export const manifestActionSchema = z.enum([
  "create",
  "update",
  "unchanged",
  "none",
]);
export type ManifestAction = z.infer<typeof manifestActionSchema>;

export const manifestReferenceResolutionSchema = z.enum([
  "manifest",
  "synced",
  "missing",
]);

export const manifestDocumentResultSchema = z.object({
  index: z.number().int().describe("0-based position of the document in the text."),
  line: z.number().int().describe("1-based line the document starts on."),
  apiVersion: z.string().optional(),
  kind: z.string().optional(),
  name: z.string().optional().describe("metadata.name."),
  valid: z.boolean().describe("true when the document has no error."),
  action: manifestActionSchema.describe(
    "What the next sync would do: create a new object, update a changed one, skip an unchanged one, or none when the document is invalid.",
  ),
  owner: z
    .object({
      providerId: z.string(),
      repository: z.string(),
      filePath: z.string(),
    })
    .optional()
    .describe("Where the object is synced from today, when it already exists."),
  references: z.array(
    z.object({
      path: z.string(),
      apiVersion: z.string().describe("apiVersion of the referenced kind."),
      kind: z.string(),
      name: z.string(),
      resolution: manifestReferenceResolutionSchema.describe(
        "manifest: defined in the same text. synced: already managed from a repository. missing: neither, the sync would fail.",
      ),
    }),
  ),
  secrets: z.array(
    z.object({
      name: z.string(),
      exists: z.boolean().describe("Whether a secret with this name exists."),
    }),
  ),
  issues: z.array(manifestIssueSchema),
});
export type ManifestDocumentResult = z.infer<typeof manifestDocumentResultSchema>;

export const manifestValidationResultSchema = z.object({
  valid: z.boolean().describe("true when no document has an error."),
  documents: z.array(manifestDocumentResultSchema),
  issues: z
    .array(manifestIssueSchema)
    .describe("Problems that concern the whole text, for example an apply-order cycle."),
  applyOrder: z
    .array(z.object({ apiVersion: z.string(), kind: z.string(), name: z.string() }))
    .describe("The order a sync applies the valid documents in (dependencies first)."),
  summary: z.object({
    documents: z.number().int(),
    create: z.number().int(),
    update: z.number().int(),
    unchanged: z.number().int(),
    invalid: z.number().int(),
    warnings: z.number().int(),
  }),
});
export type ManifestValidationResult = z.infer<typeof manifestValidationResultSchema>;
