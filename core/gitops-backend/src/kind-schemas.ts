import { parse } from "yaml";
import {
  apiVersionPatternOf,
  namespaceOf,
  type KindDocs,
} from "@checkstack/gitops-common";

/** A JSON Schema object. */
type JsonSchema = Record<string, unknown>;

const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Rewrite the `$ref`s of a schema that is being embedded under
 * `#/properties/spec`: a `$ref: "#"` pointed at the root of the standalone
 * schema, which is now the `spec` subschema.
 */
function retargetRoot({
  value,
  rootPointer,
}: {
  value: unknown;
  rootPointer: string;
}): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => retargetRoot({ value: item, rootPointer }));
  }
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    result[key] =
      key === "$ref" && child === "#"
        ? rootPointer
        : retargetRoot({ value: child, rootPointer });
  }
  return result;
}

/**
 * Embed the JSON Schema of `spec` into a document schema: its `$schema` is
 * dropped, its `$defs` hoisted to the document root (their `#/$defs/...`
 * pointers then stay valid) and a self reference (`#`) retargeted.
 */
function embedSpecSchema({ spec }: { spec: JsonSchema }): {
  schema: JsonSchema;
  defs: Record<string, unknown>;
} {
  const { $schema: _dialect, $defs, ...rest } = spec;
  const defs = isRecord($defs) ? $defs : {};
  const retargeted = retargetRoot({
    value: rest,
    rootPointer: "#/properties/spec",
  }) as JsonSchema;
  return { schema: retargeted, defs };
}

/** Parse the YAML examples of a kind's docs for the schema's `examples`. */
function parseExamples({ docs }: { docs: KindDocs | undefined }): unknown[] {
  if (!docs) return [];
  const examples: unknown[] = [];
  for (const yaml of [docs.minimalExample, ...docs.examples.map((e) => e.yaml)]) {
    try {
      const parsed = parse(yaml);
      if (isRecord(parsed)) examples.push(parsed);
    } catch {
      // A broken example is caught by the plugin's tests; skip it here.
    }
  }
  return examples.slice(0, 3);
}

/**
 * JSON Schema (draft 2020-12) of one complete manifest document of a kind.
 * Editors (VS Code YAML) use it for validation, completion and hover.
 */
export function buildDocumentSchema({
  apiVersion,
  kind,
  summary,
  metadataSchema,
  mergedSpecSchema,
  docs,
}: {
  apiVersion: string;
  kind: string;
  summary: string | undefined;
  metadataSchema: JsonSchema;
  mergedSpecSchema: JsonSchema;
  docs: KindDocs | undefined;
}): JsonSchema {
  const { schema: spec, defs } = embedSpecSchema({ spec: mergedSpecSchema });
  const { $schema: _metadataDialect, ...metadata } = metadataSchema;
  const schema: JsonSchema = {
    $schema: JSON_SCHEMA_DIALECT,
    title: `Checkstack ${kind}`,
    ...(summary === undefined ? {} : { description: summary }),
    type: "object",
    required: ["apiVersion", "kind", "metadata", "spec"],
    properties: {
      apiVersion: {
        const: apiVersion,
        description: "Versioned API identifier of the manifest.",
      },
      kind: { const: kind, description: "What the manifest describes, for example a System." },
      metadata,
      spec,
    },
    ...(Object.keys(defs).length > 0 ? { $defs: defs } : {}),
  };
  const examples = parseExamples({ docs });
  if (examples.length > 0) schema.examples = examples;
  return schema;
}

/**
 * JSON Schema that accepts a document of ANY registered kind: each document
 * is checked against the schema of the kind its `apiVersion` and `kind` name.
 * One modeline then covers a multi-document file that mixes kinds.
 */
export function buildAnyKindSchema({
  kinds,
  schemaUrlOf,
}: {
  kinds: Array<{ apiVersion: string; kind: string }>;
  schemaUrlOf: (params: { apiVersion: string; kind: string }) => string;
}): JsonSchema {
  const sorted = kinds.toSorted((a, b) => a.kind.localeCompare(b.kind));
  return {
    $schema: JSON_SCHEMA_DIALECT,
    title: "Checkstack manifest",
    description:
      "A Checkstack GitOps manifest document of any registered kind. The apiVersion and kind fields decide which fields it has.",
    type: "object",
    required: ["apiVersion", "kind", "metadata"],
    properties: {
      apiVersion: { type: "string", description: "Versioned API identifier." },
      kind: {
        enum: [...new Set(sorted.map((k) => k.kind))],
        description: "What the manifest describes, for example a System.",
      },
    },
    allOf: sorted.map((k) => {
      return {
        if: {
          properties: {
            apiVersion: {
              pattern: apiVersionPatternOf(namespaceOf(k.apiVersion)),
            },
            kind: { const: k.kind },
          },
          required: ["apiVersion", "kind"],
        },
        // JSON Schema `if`/`then`, not a promise.
        // eslint-disable-next-line unicorn/no-thenable
        then: { $ref: schemaUrlOf(k) },
      };
    }),
  };
}
