import { pluginIconSchema } from "@checkstack/common";
import { z } from "zod";
import {
  kindDocsSchema,
  kindExtensionDocsSchema,
  kindPluginSchema,
} from "./kind-docs";

/** A documented variant of a polymorphic field (for example one strategy's config). */
export const kindVariantSchema = z.object({
  fieldPath: z
    .string()
    .describe("Field the variant documents, for example config or actions[].config."),
  variantId: z.string().optional().describe("Value that selects the variant."),
  label: z.string().describe("Human-readable name of the variant."),
  description: z.string().optional().describe("Markdown description of the variant."),
  specSchema: z.record(z.string(), z.unknown()).describe("JSON Schema of the variant."),
  conditions: z
    .array(z.object({ fieldPath: z.string(), variantIds: z.array(z.string()) }))
    .optional()
    .describe("The variant only applies when these sibling fields have one of the listed values."),
});
export type KindVariant = z.infer<typeof kindVariantSchema>;

/** Everything the registry knows about one kind. */
export const kindDescriptionSchema = z.object({
  apiVersion: z.string().describe("apiVersion to write in the manifest."),
  kind: z.string().describe("kind to write in the manifest."),
  label: z.string().optional().describe("Name people read for the kind (defaults to `kind`)."),
  icon: pluginIconSchema.optional().describe("Icon of the kind: a name or a { svg } / { url } logo."),
  plugin: kindPluginSchema
    .optional()
    .describe("Plugin that owns the kind."),
  documented: z
    .boolean()
    .describe("false when the owning plugin ships no docs for the kind (a schema is all there is)."),
  docs: kindDocsSchema.optional(),
  metadataSchema: z
    .record(z.string(), z.unknown())
    .describe("JSON Schema of `metadata` (common to every kind)."),
  specSchema: z
    .record(z.string(), z.unknown())
    .describe("JSON Schema of the kind's own `spec` fields, without extensions."),
  mergedSpecSchema: z
    .record(z.string(), z.unknown())
    .describe("JSON Schema of the whole `spec`: own fields plus every extension namespace."),
  documentSchema: z
    .record(z.string(), z.unknown())
    .describe("JSON Schema of a complete manifest document of this kind."),
  schemaPath: z
    .string()
    .describe("Path where an editor can fetch documentSchema (see the Editor support section)."),
  extensions: z.array(
    z.object({
      namespace: z.string().describe("Key under `spec` the extension owns."),
      plugin: kindPluginSchema.optional().describe("Plugin that contributes the extension."),
      specSchema: z.record(z.string(), z.unknown()),
      docs: kindExtensionDocsSchema.optional(),
    }),
  ),
  specSchemaDocumentation: z.array(kindVariantSchema),
});
export type KindDescription = z.infer<typeof kindDescriptionSchema>;
