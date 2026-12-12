import type { KindDescription } from "@checkstack/gitops-common";

type Schema = Record<string, unknown>;

function isRecord(value: unknown): value is Schema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The schema the Kind registry shows for a kind: the whole manifest document
 * (apiVersion, kind, metadata, spec) with every extension namespace marked
 * `x-added-by` with the plugin that contributes it and described by the
 * extension's summary. The shared schema viewer renders the marker as a badge.
 */
export function buildKindDisplaySchema({
  kind,
}: {
  kind: KindDescription;
}): Schema {
  const document = kind.documentSchema as Schema;
  const properties = isRecord(document.properties) ? document.properties : {};
  const spec = isRecord(properties.spec) ? properties.spec : undefined;
  if (!spec || !isRecord(spec.properties)) return document;

  const annotated: Schema = { ...spec.properties };
  for (const extension of kind.extensions) {
    const current = annotated[extension.namespace];
    if (!isRecord(current)) continue;
    annotated[extension.namespace] = {
      ...current,
      ...(extension.plugin ? { "x-added-by": extension.plugin.title } : {}),
      ...(extension.docs ? { description: extension.docs.summary } : {}),
    };
  }
  return {
    ...document,
    properties: {
      ...properties,
      spec: { ...spec, properties: annotated },
    },
  };
}
