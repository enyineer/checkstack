import { z } from "zod";

interface JsonNode {
  type?: string | string[];
  maxLength?: number;
  format?: string;
  enum?: unknown[];
  const?: unknown;
  maxItems?: number;
  properties?: Record<string, JsonNode>;
  items?: JsonNode;
  prefixItems?: JsonNode[];
  anyOf?: JsonNode[];
  oneOf?: JsonNode[];
  allOf?: JsonNode[];
  additionalProperties?: JsonNode | boolean;
  $ref?: string;
  $defs?: Record<string, JsonNode>;
}

/** String formats whose length is already fixed or tightly bounded by the format. */
const SELF_BOUNDED_FORMATS = new Set(["uuid", "date-time", "date", "time"]);

function isString({ node }: { node: JsonNode }): boolean {
  return Array.isArray(node.type)
    ? node.type.includes("string")
    : node.type === "string";
}

function isArray({ node }: { node: JsonNode }): boolean {
  return Array.isArray(node.type)
    ? node.type.includes("array")
    : node.type === "array";
}

function auditNode({
  node,
  path,
  issues,
  defs,
  visiting,
}: {
  node: JsonNode;
  path: string;
  issues: string[];
  defs: Record<string, JsonNode>;
  visiting: Set<string>;
}): void {
  if (node.$ref) {
    const name = node.$ref.replace("#/$defs/", "");
    // A recursive schema is audited once per path through it.
    if (visiting.has(name) || !defs[name]) return;
    visiting.add(name);
    auditNode({ node: defs[name], path, issues, defs, visiting });
    visiting.delete(name);
    return;
  }
  if (
    isString({ node }) &&
    node.maxLength === undefined &&
    !node.enum &&
    node.const === undefined &&
    !(node.format && SELF_BOUNDED_FORMATS.has(node.format))
  ) {
    issues.push(`${path || "(root)"}: string without .max()`);
  }
  if (isArray({ node }) && node.maxItems === undefined) {
    issues.push(`${path || "(root)"}: array without .max()`);
  }
  for (const [name, child] of Object.entries(node.properties ?? {})) {
    auditNode({
      node: child,
      path: path ? `${path}.${name}` : name,
      issues,
      defs,
      visiting,
    });
  }
  if (node.items) {
    auditNode({ node: node.items, path: `${path}[]`, issues, defs, visiting });
  }
  for (const [index, child] of (node.prefixItems ?? []).entries()) {
    auditNode({
      node: child,
      path: `${path}[${index}]`,
      issues,
      defs,
      visiting,
    });
  }
  if (
    node.additionalProperties &&
    typeof node.additionalProperties === "object"
  ) {
    auditNode({
      node: node.additionalProperties,
      path: `${path}{}`,
      issues,
      defs,
      visiting,
    });
  }
  for (const variant of [
    ...(node.anyOf ?? []),
    ...(node.oneOf ?? []),
    ...(node.allOf ?? []),
  ]) {
    auditNode({ node: variant, path, issues, defs, visiting });
  }
}

/**
 * Audit ONE procedure input schema: every string and array must be bounded
 * (`.max()`), unless it is an enum, a constant or a self-bounded format (uuid,
 * date-time). Returns one readable issue per problem; empty means bounded.
 * Numbers are not audited here (an unbounded number cannot exhaust memory).
 */
export function auditInputSchemaBounds({
  schema,
}: {
  schema: z.ZodType;
}): string[] {
  let json: JsonNode;
  try {
    json = z.toJSONSchema(schema, {
      io: "input",
      unrepresentable: "any",
      cycles: "ref",
    }) as JsonNode;
  } catch {
    return [];
  }
  const issues: string[] = [];
  auditNode({
    node: json,
    path: "",
    issues,
    defs: json.$defs ?? {},
    visiting: new Set(),
  });
  return issues;
}

export interface ContractBoundsIssue {
  procedure: string;
  issue: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function collect({
  value,
  prefix,
  into,
}: {
  value: unknown;
  prefix: string;
  into: Map<string, z.ZodType>;
}): void {
  if (!isRecord(value)) return;
  const orpc = value["~orpc"];
  if (isRecord(orpc)) {
    const input = orpc.inputSchema;
    if (isRecord(input) && "_zod" in input) into.set(prefix, input as unknown as z.ZodType);
    return;
  }
  if (Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    collect({ value: child, prefix: prefix ? `${prefix}.${key}` : key, into });
  }
}

/**
 * Audit every procedure input of a contract router (nested routers included):
 * each string and array must carry a bound so no endpoint accepts an unbounded
 * payload. Pure; returns every issue at once with the procedure path.
 */
export function auditContractInputBounds({
  contract,
  seen = new WeakSet<object>(),
}: {
  contract: unknown;
  /** Input schemas already audited (pass one set across re-exports of a contract). */
  seen?: WeakSet<object>;
}): ContractBoundsIssue[] {
  const inputs = new Map<string, z.ZodType>();
  collect({ value: contract, prefix: "", into: inputs });
  const issues: ContractBoundsIssue[] = [];
  for (const [procedure, schema] of inputs) {
    if (seen.has(schema)) continue;
    seen.add(schema);
    for (const issue of auditInputSchemaBounds({ schema })) {
      issues.push({ procedure, issue });
    }
  }
  return issues;
}
