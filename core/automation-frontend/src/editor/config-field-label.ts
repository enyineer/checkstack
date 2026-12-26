import { humanizeKey } from "@checkstack/ui";
import { z } from "zod";
import type { DefinitionIssue } from "./editor-validation";

/** The parts of a config's JSON schema that name its fields. */
interface NamedSchema {
  title?: string;
  properties?: Record<string, NamedSchema>;
  items?: NamedSchema;
  anyOf?: NamedSchema[];
  oneOf?: NamedSchema[];
}

const NamedSchemaSchema: z.ZodType<NamedSchema> = z.lazy(() =>
  z.object({
    title: z.string().optional(),
    properties: z.record(z.string(), NamedSchemaSchema).optional(),
    items: z.union([NamedSchemaSchema, z.unknown().transform((): NamedSchema => ({}))]).optional(),
    anyOf: z.array(NamedSchemaSchema).optional(),
    oneOf: z.array(NamedSchemaSchema).optional(),
  }),
);

function childOf({
  schema,
  segment,
}: {
  schema: NamedSchema;
  segment: string | number;
}): NamedSchema | undefined {
  const direct = typeof segment === "number" ? schema.items : schema.properties?.[segment];
  if (direct) return direct;
  for (const variant of [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) {
    const found = childOf({ schema: variant, segment });
    if (found) return found;
  }
  return undefined;
}

/**
 * What the form calls the config field at `path` ("Severity"): the title from
 * the plugin's schema, as the field itself shows it.
 */
export function configFieldLabel({
  schema,
  path,
}: {
  schema: unknown;
  path: ReadonlyArray<string | number>;
}): string | undefined {
  const parsed = NamedSchemaSchema.safeParse(schema);
  let current: NamedSchema | undefined = parsed.success ? parsed.data : undefined;
  let label: string | undefined;
  for (const segment of path) {
    current = current && childOf({ schema: current, segment });
    if (typeof segment === "string") label = current?.title ?? humanizeKey(segment);
  }
  return label;
}

function nodeAt({
  definition,
  path,
}: {
  definition: unknown;
  path: ReadonlyArray<string | number>;
}): unknown {
  let node = definition;
  for (const segment of path) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string | number, unknown>)[segment];
  }
  return node;
}

/** Problems with the label of the config field they are about, when there is one. */
export function withFieldLabels({
  issues,
  definition,
  schemaOf,
}: {
  issues: readonly DefinitionIssue[];
  definition: unknown;
  /** The config schema of an action or trigger id. */
  schemaOf: (qualifiedId: string) => unknown;
}): DefinitionIssue[] {
  return issues.map((issue) => {
    const at = issue.path.lastIndexOf("config");
    if (at === -1 || at === issue.path.length - 1) return issue;
    const node = nodeAt({ definition, path: issue.path.slice(0, at) });
    if (node === null || typeof node !== "object") return issue;
    const { action, event } = node as { action?: unknown; event?: unknown };
    const id = typeof action === "string" ? action : event;
    if (typeof id !== "string") return issue;
    const field = configFieldLabel({ schema: schemaOf(id), path: issue.path.slice(at + 1) });
    return field === undefined ? issue : { ...issue, field };
  });
}
