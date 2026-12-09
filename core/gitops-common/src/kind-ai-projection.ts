/**
 * Lean, model-facing projections of the kind registry outputs. The full
 * output (every JSON Schema, every variant) is far too large for a tool
 * result, so an agent first lists kinds, then reads one, then one variant.
 * Both functions are defensive: an unexpected shape is returned unchanged.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function summarizeKind(kind: Record<string, unknown>): Record<string, unknown> {
  const docs = isRecord(kind.docs) ? kind.docs : undefined;
  const plugin = isRecord(kind.plugin) ? kind.plugin : undefined;
  const extensions = Array.isArray(kind.extensions) ? kind.extensions : [];
  return {
    apiVersion: kind.apiVersion,
    kind: kind.kind,
    plugin: plugin?.title,
    summary: docs?.summary,
    dependsOn: docs?.dependsOn,
    extensionNamespaces: extensions
      .filter((extension) => isRecord(extension))
      .map((extension) => extension.namespace),
    documented: kind.documented,
  };
}

/** `gitops.listKinds` for a model: one short row per kind. */
export function projectKindListForAi(output: unknown): unknown {
  if (!Array.isArray(output)) return output;
  return output.map((item) => (isRecord(item) ? summarizeKind(item) : item));
}

/** `gitops.getKind` for a model: the kind without the editor-only and bulky parts. */
export function projectKindForAi(output: unknown): unknown {
  if (!isRecord(output)) return output;
  const specSchemaDocumentation = output.specSchemaDocumentation;
  const omitted = new Set([
    "documentSchema",
    "mergedSpecSchema",
    "specSchemaDocumentation",
  ]);
  const rest = Object.fromEntries(
    Object.entries(output).filter(([key]) => !omitted.has(key)),
  );
  const variants = Array.isArray(specSchemaDocumentation)
    ? specSchemaDocumentation.filter((variant) => isRecord(variant)).map((variant) => ({
        fieldPath: variant.fieldPath,
        variantId: variant.variantId,
        label: variant.label,
        description: variant.description,
        conditions: variant.conditions,
      }))
    : [];
  return {
    ...rest,
    variants,
    variantsNote:
      variants.length > 0
        ? "Use the getKindVariant tool with a fieldPath and variantId to read one variant's JSON Schema."
        : undefined,
  };
}
