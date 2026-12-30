/**
 * Guard: a confirm card never prints a bare record id.
 *
 * Every write tool generated from a contract is checked twice: each id field of
 * its input must have a way to be named (`namingContextOf` / `classifyField`),
 * and a dry run with sentinel ids must not print any of them in the summary,
 * the rows or the changes. A field that fails needs `ai.names` on the procedure.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { isContractProcedure } from "@orpc/contract";
import { toJsonSchema } from "../core/common/src/schema-utils.ts";
import {
  buildCardPreview,
  collectContractExposures,
  collectNamedResourceTypes,
  namingContextOf,
  planProjectedInput,
} from "../core/ai-backend/src/projection.ts";
import { classifyField } from "../core/ai-backend/src/preview-names.ts";
import {
  changeRowsFor,
  previewDetailsFor,
} from "../core/ai-backend/src/propose-apply/preview-details.ts";

interface SchemaNode {
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  anyOf?: SchemaNode[];
  oneOf?: SchemaNode[];
  allOf?: SchemaNode[];
  additionalProperties?: SchemaNode | boolean;
  enum?: unknown[];
  const?: unknown;
}

const contracts = new Map<string, Record<string, unknown>>();
for (const pattern of ["core/*-common/src/index.ts", "plugins/*-common/src/index.ts"]) {
  for await (const file of new Glob(pattern).scan(`${import.meta.dir}/..`)) {
    const directory = file.slice(0, -"/index.ts".length);
    const rpc = Bun.file(`${import.meta.dir}/../${directory}/rpc-contract.ts`);
    if (!(await rpc.exists())) continue;
    const metadata = await import(`../${directory}/plugin-metadata.ts`);
    const module = await import(`../${directory}/rpc-contract.ts`);
    const merged: Record<string, unknown> = {};
    for (const value of Object.values(module)) {
      if (typeof value !== "object" || value === null) continue;
      for (const [key, procedure] of Object.entries(value)) {
        if (isContractProcedure(procedure)) merged[key] = procedure;
      }
    }
    contracts.set(metadata.pluginMetadata.pluginId, merged);
  }
}

const resourceTypes = collectNamedResourceTypes({ contracts });
const writeTools = collectContractExposures({ contracts }).projections.filter(
  (spec) => spec.exposure.effect !== "read",
);

/** The object schemas a node can be (through unions). */
function objects(node: SchemaNode): SchemaNode[] {
  const branches = node.anyOf ?? node.oneOf ?? node.allOf;
  if (branches) return branches.flatMap((branch) => objects(branch));
  return node.properties || node.items ? [node] : [];
}

/** The schemas at a dotted path. */
function at(node: SchemaNode, path: string): SchemaNode[] {
  let found = [node];
  for (const key of path.split(".")) {
    found = found.flatMap((current) => {
      const branches = current.anyOf ?? current.oneOf ?? current.allOf;
      return (branches ?? [current]).flatMap((branch) => {
        const next = branch.properties?.[key];
        return next ? [next] : [];
      });
    });
  }
  return found;
}

/** An input filling every field of the schema; ids hold recognizable values. */
function sample(node: SchemaNode | undefined, path: string, ids: Map<string, string>): unknown {
  if (!node) return "text";
  if (node.const !== undefined) return node.const;
  if (node.enum) return node.enum[0];
  const branch = (node.anyOf ?? node.oneOf)?.find((candidate) => candidate.type !== "null");
  if (branch) return sample(branch, path, ids);
  if (node.allOf) return sample(node.allOf[0], path, ids);
  const type = Array.isArray(node.type) ? node.type[0] : node.type;
  if (type === "object" || node.properties) {
    return Object.fromEntries(
      Object.entries(node.properties ?? {}).map(([key, child]) => [
        key,
        sample(child, path === "" ? key : `${path}.${key}`, ids),
      ]),
    );
  }
  if (type === "array") return [sample(node.items, path, ids)];
  if (type === "number" || type === "integer") return 1;
  if (type === "boolean") return true;
  const key = path.slice(path.lastIndexOf(".") + 1);
  if (!/^(id|ids)$|[a-z0-9](Id|Ids)$/.test(key)) return "text";
  const value = `sentinel-${ids.size}`;
  ids.set(path, value);
  return value;
}

/** Answers every read with a record carrying whatever is asked of it. */
const emptyRpcClient = {
  forPlugin: () =>
    new Proxy(
      {},
      {
        get: (_target, procedure) => async () =>
          procedure === "pickResources" ? { items: [], hasMore: false, selected: [] } : [],
      },
    ),
};

function toolFacts(spec: (typeof writeTools)[number]) {
  const def = (spec.procedure as unknown as { "~orpc": { inputSchema?: never } })["~orpc"];
  const plan = planProjectedInput({ schema: def.inputSchema });
  const ids = new Map<string, string>();
  const input = sample(toJsonSchema(plan.schema, { io: "input" }) as SchemaNode, "", ids);
  return { plan, ids, input, context: namingContextOf({ ...spec, resourceTypes }) };
}

describe("confirm cards name their records", () => {
  it("covers the generated write tools", () => {
    expect(writeTools.length).toBeGreaterThan(150);
  });

  it("has a naming for every id field of every write tool", () => {
    const uncovered: string[] = [];
    for (const spec of writeTools) {
      const { ids, input, context } = toolFacts(spec);
      for (const path of ids.keys()) {
        const naming = classifyField({
          path,
          sibling: (field) => (input as Record<string, unknown>)[field],
          context,
        });
        // A `resourceFrom` field depends on the sample value of its sibling.
        const fromSibling = context.names?.[path] && "resourceFrom" in context.names[path];
        if (naming?.kind === "unclassified" && !fromSibling) {
          uncovered.push(`${spec.pluginId}.${spec.procedureKey}: ${path}`);
        }
      }
    }
    expect(uncovered).toEqual([]);
  });

  it("reads names only from read procedures that exist", () => {
    const broken: string[] = [];
    for (const spec of writeTools) {
      if (spec.exposure.effect === "read") continue;
      for (const [path, naming] of Object.entries(spec.exposure.names ?? {})) {
        if (!("read" in naming)) continue;
        for (const { plugin, procedure } of [naming.read, ...(naming.read.each ? [naming.read.each] : [])]) {
          const contract = contracts.get(plugin ?? spec.pluginId);
          const target = contract?.[procedure] as
            | { "~orpc": { meta?: { operationType?: string } } }
            | undefined;
          if (target?.["~orpc"].meta?.operationType !== "query") {
            broken.push(`${spec.pluginId}.${spec.procedureKey}: ${path} -> ${procedure}`);
          }
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("calls each naming read with an input it accepts", () => {
    const rejected: string[] = [];
    for (const spec of writeTools) {
      if (spec.exposure.effect === "read") continue;
      for (const [path, naming] of Object.entries(spec.exposure.names ?? {})) {
        if (!("read" in naming)) continue;
        const contract = contracts.get(naming.read.plugin ?? spec.pluginId);
        const target = contract?.[naming.read.procedure] as {
          "~orpc": { inputSchema?: { "~standard": { validate: (v: unknown) => unknown } } };
        };
        const { each } = naming.read;
        const args = {
          ...naming.read.input,
          ...Object.fromEntries(
            [...Object.keys(naming.read.args ?? {}), ...(each ? [each.arg] : [])].map((field) => [
              field,
              naming.read.args?.[field] === "$ids" ? ["text"] : "text",
            ]),
          ),
        };
        const result = target["~orpc"].inputSchema?.["~standard"].validate(
          Object.keys(args).length === 0 ? undefined : args,
        ) as { issues?: { path?: unknown[] }[] } | undefined;
        if (result?.issues) {
          rejected.push(
            `${spec.pluginId}.${spec.procedureKey}: ${path} -> ${naming.read.procedure} ${JSON.stringify(result.issues.map((issue) => issue.path))}`,
          );
        }
      }
    }
    expect(rejected).toEqual([]);
  });

  it("reads only paths the procedure's output has", () => {
    const broken: string[] = [];
    let checked = 0;
    for (const spec of writeTools) {
      if (spec.exposure.effect === "read") continue;
      for (const [path, naming] of Object.entries(spec.exposure.names ?? {})) {
        if (!("read" in naming)) continue;
        checked++;
        const { procedure, plugin, items, match = "id", label, paging } = naming.read;
        const contract = contracts.get(plugin ?? spec.pluginId);
        const def = (
          contract?.[procedure] as { "~orpc": { outputSchema?: never; inputSchema?: never } }
        )["~orpc"];
        const where = `${spec.pluginId}.${spec.procedureKey}: ${path} -> ${procedure}`;
        const output = toJsonSchema(def.outputSchema!, { io: "output" }) as SchemaNode;
        const found = items ? at(output, items) : objects(output);
        const records = found.flatMap((node) => (node.items ? objects(node.items) : objects(node)));
        const has = (field: string) => records.some((record) => at(record, field).length > 0);
        if (records.length === 0) broken.push(`${where}: items "${items ?? ""}"`);
        else if (!has(match)) broken.push(`${where}: match "${match}"`);
        else if (label) {
          for (const [, field] of label.matchAll(/current\.([\w.]+)/g)) {
            if (!has(field!)) broken.push(`${where}: label "${field}"`);
          }
        } else if (!["name", "title", "label", "displayName"].some((field) => has(field))) {
          broken.push(`${where}: no name field and no label`);
        }
        const input = def.inputSchema
          ? (toJsonSchema(def.inputSchema, { io: "input" }) as SchemaNode)
          : undefined;
        const takes = (field: string) => !!input && at(input, field).length > 0;
        // A list that can be truncated is paged, or filtered by the ids.
        const filtered = Object.values(naming.read.args ?? {}).includes("$ids");
        if (takes("limit") && !filtered && !paging) broken.push(`${where}: needs paging`);
        if (paging === "offset" && !(takes("offset") && naming.read.input?.["limit"])) {
          broken.push(`${where}: offset paging needs offset and input.limit`);
        }
        if (paging === "cursor" && !(takes("cursor") && at(output, "nextCursor").length > 0)) {
          broken.push(`${where}: cursor paging needs cursor and nextCursor`);
        }
        for (const field of Object.keys(naming.read.args ?? {})) {
          if (!takes(field)) broken.push(`${where}: args "${field}"`);
        }
      }
    }
    expect(checked).toBeGreaterThan(40);
    expect(broken).toEqual([]);
  });

  it("prints no bare id in any summary, row or change", async () => {
    const leaks: string[] = [];
    for (const spec of writeTools) {
      if (spec.exposure.effect === "read") continue;
      const { plan, ids, input, context } = toolFacts(spec);
      const { preview } = spec.exposure;
      // Ids of the loaded record must be named too (a title, a "before" value).
      const current = {
        name: "Record",
        title: "Record",
        reference: "REF-1",
        severity: "minor",
        systemId: "sentinel-current-system",
        systemIds: ["sentinel-current-systems"],
        objective: { systemId: "sentinel-current-objective" },
      };
      const card = await buildCardPreview({
        preview,
        fallbackSummary: "Do it.",
        input,
        current: preview?.current ? current : undefined,
        context,
        rpcClient: emptyRpcClient as never,
      });
      const rows = previewDetailsFor({
        preview: card,
        input: plan.schema,
      });
      const changes = changeRowsFor({
        preview: card,
        input: plan.schema,
      });
      const shown = JSON.stringify({ summary: card.summary, rows, changes });
      // Ids the platform shows on purpose (type ids, keys inside a draft).
      const meantToBeRead = new Set(
        [...ids]
          .filter(([path]) => {
            const naming = classifyField({
              path,
              sibling: (field) => (input as Record<string, unknown>)[field],
              context,
            });
            return !naming || naming.kind === "readable";
          })
          .map(([, value]) => value),
      );
      for (const [value] of shown.matchAll(/sentinel-[a-z0-9-]+/g)) {
        if (!meantToBeRead.has(value)) leaks.push(`${spec.pluginId}.${spec.procedureKey}: ${value}`);
      }
    }
    expect([...new Set(leaks)]).toEqual([]);
  });
});
