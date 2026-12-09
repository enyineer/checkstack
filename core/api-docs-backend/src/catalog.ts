/**
 * Builds the endpoint documentation from the live contract map: the single
 * place that turns `meta` + zod schemas into what the reference page and the
 * `api-docs.*` MCP tools return. Pure (no services), so it is unit-testable.
 */
import { z } from "zod";
import {
  buildAuthorizationSpec,
  resolveProcedureGate,
  type ProcedureGate,
  type ProcedureWithMeta,
  resolveProcedureDocs,
  type AccessRule,
  type DocumentableMeta,
  type InstanceAccessConfig,
  type ProcedureDeprecation,
  inputIsOptional,
  parseJsonSchema,
  schemaToExample,
  type JsonSchema,
  trimTrailingSlashes,
} from "@checkstack/common";
import {
  API_OVERVIEW_SECTIONS,
  STANDARD_ERROR_CODES,
  buildRequestExamples,
  renderOverviewText,
  type ApiOverview,
  type EndpointDetail,
  type EndpointGate,
  type EndpointSummary,
} from "@checkstack/api-docs-common";

type ProcedureMeta = DocumentableMeta & {
  instanceAccess?: InstanceAccessConfig;
  accessNote?: { summary: string };
  access?: AccessRule[];
  deprecated?: ProcedureDeprecation;
};

interface ProcedureDef {
  meta?: ProcedureMeta;
  inputSchema?: unknown;
  outputSchema?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function procedureDef(value: unknown): ProcedureDef | undefined {
  if (!isRecord(value)) return undefined;
  const def = value["~orpc"];
  if (!isRecord(def) || !isRecord(def.meta)) return undefined;
  return def as ProcedureDef;
}

/** zod -> JSON Schema, with dates as `date-time` strings (what the wire carries). */
export function schemaToJsonSchema({
  schema,
  io,
}: {
  schema: unknown;
  io: "input" | "output";
}): JsonSchema | null {
  if (!isRecord(schema) || !("_zod" in schema)) return null;
  const json = z.toJSONSchema(schema as unknown as z.ZodType, {
    io,
    unrepresentable: "any",
    target: "draft-2020-12",
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema._zod.def.type === "date") {
        jsonSchema.type = "string";
        jsonSchema.format = "date-time";
      }
    },
  });
  delete (json as Record<string, unknown>).$schema;
  return parseJsonSchema(json);
}

/** `script-packages` -> `Script packages` when a plugin declares no title. */
export function prettifyPluginId({ pluginId }: { pluginId: string }): string {
  const spaced = pluginId.replaceAll("-", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export interface CatalogEntry {
  plugin: string;
  procedure: string;
  version: number;
  def: ProcedureDef & { meta: ProcedureMeta };
}

/** Every procedure of every plugin's current contract, sorted plugin then name. */
export function collectEntries({
  contracts,
  getVersion,
}: {
  contracts: ReadonlyMap<string, unknown>;
  getVersion?: (pluginId: string) => number;
}): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  for (const [plugin, contract] of contracts) {
    if (!isRecord(contract)) continue;
    for (const [procedure, value] of Object.entries(contract)) {
      const def = procedureDef(value);
      if (!def?.meta) continue;
      entries.push({
        plugin,
        procedure,
        version: getVersion?.(plugin) ?? 1,
        def: def as CatalogEntry["def"],
      });
    }
  }
  return entries.toSorted(
    (a, b) =>
      a.plugin.localeCompare(b.plugin) || a.procedure.localeCompare(b.procedure),
  );
}

function isExternal(userType: string | undefined): boolean {
  return userType === "authenticated" || userType === "public";
}

const USER_TYPES = new Set(["anonymous", "public", "user", "service", "authenticated"]);

function qualified(rule: { pluginId: string; id: string }): string {
  return `${rule.pluginId}.${rule.id}`;
}

/** Serializable form of the derived frontend gate (see `resolveProcedureGate`). */
export function gateOf({ meta }: { meta: ProcedureMeta }): EndpointGate {
  if ((meta.access ?? []).length === 0) return { kind: "none" };
  let gate: ProcedureGate;
  try {
    gate = resolveProcedureGate({
      procedure: { "~orpc": { meta } } as unknown as ProcedureWithMeta,
    });
  } catch {
    return { kind: "none" };
  }
  const parentRule = gate.parent?.accessRule ?? gate.parentAccessRule;
  return {
    kind: gate.kind,
    ruleId: qualified(gate.accessRule),
    objectType: gate.objectType,
    action: gate.action,
    ...(parentRule ? { parentRuleId: qualified(parentRule) } : {}),
    ...(gate.parent?.action ?? gate.parentAction
      ? { parentAction: gate.parent?.action ?? gate.parentAction }
      : {}),
    ...(gate.parentType ? { parentType: gate.parentType } : {}),
    ...(gate.alsoAcceptCreatorOf ? { alsoAcceptCreatorOf: gate.alsoAcceptCreatorOf } : {}),
  };
}

export function summarizeEntry({
  entry,
  pluginTitle,
}: {
  entry: CatalogEntry;
  pluginTitle: string;
}): EndpointSummary {
  const { meta } = entry.def;
  const docs = resolveProcedureDocs({ meta });
  const userType = USER_TYPES.has(meta.userType)
    ? meta.userType
    : "authenticated";
  return {
    id: `${entry.plugin}.${entry.procedure}`,
    plugin: entry.plugin,
    pluginTitle,
    procedure: entry.procedure,
    version: entry.version,
    method: meta.operationType === "query" ? "GET" : "POST",
    path: `/rest/${entry.plugin}/v${entry.version}/${entry.procedure}`,
    summary: docs.summary,
    effect: docs.effect,
    userType,
    externallyAccessible: isExternal(userType),
    accessRules: (meta.access ?? []).map((rule) => `${entry.plugin}.${rule.id}`),
    ...(meta.deprecated ? { deprecated: meta.deprecated } : {}),
    gate: gateOf({ meta }),
  };
}

/** Pagination hints derived from the input schema, so notes never go stale. */
export function deriveSchemaNotes({
  input,
  output,
}: {
  input: JsonSchema | null;
  output: JsonSchema | null;
}): string[] {
  const notes: string[] = [];
  const props = input?.properties ?? {};
  const limit = props.limit;
  if (limit && ("offset" in props || "cursor" in props)) {
    const bounds =
      limit.maximum === undefined
        ? ""
        : ` (1 to ${limit.maximum}${limit.default === undefined ? "" : `, default ${String(limit.default)}`})`;
    notes.push(
      `Paginated: pass \`limit\`${bounds} and ${"offset" in props ? "`offset`" : "`cursor`"}; page until the response has no more items.`,
    );
  } else if (limit) {
    const max = limit.maximum === undefined ? "" : ` (at most ${limit.maximum})`;
    notes.push(`\`limit\`${max} caps the number of rows returned.`);
  }
  if (input && inputIsOptional({ schema: input }) && Object.keys(props).length > 0) {
    notes.push("Every input field is optional; send `{}` (or no query string) for the defaults.");
  }
  if (output?.properties && "total" in output.properties && "items" in output.properties) {
    notes.push("The response is `{ items, total, limit, offset }`; compare `offset + items.length` with `total`.");
  }
  return notes;
}

export function buildDetail({
  entry,
  pluginTitle,
  baseUrl,
}: {
  entry: CatalogEntry;
  pluginTitle: string;
  baseUrl: string;
}): EndpointDetail {
  const summary = summarizeEntry({ entry, pluginTitle });
  const { meta } = entry.def;
  const docs = resolveProcedureDocs({ meta });
  const authorization = buildAuthorizationSpec(meta, entry.plugin);
  const inputSchema = schemaToJsonSchema({ schema: entry.def.inputSchema, io: "input" });
  const outputSchema = schemaToJsonSchema({ schema: entry.def.outputSchema, io: "output" });
  const exampleInput = inputSchema ? schemaToExample({ schema: inputSchema }) : undefined;
  const exampleOutput = outputSchema ? schemaToExample({ schema: outputSchema }) : undefined;
  const encoding = summary.method === "GET" ? "query" : "body";
  const requests = buildRequestExamples({
    baseUrl,
    path: summary.path,
    encoding,
    input: exampleInput,
    plugin: entry.plugin,
    procedure: entry.procedure,
  });
  const schemaNotes = deriveSchemaNotes({ input: inputSchema, output: outputSchema });
  const notes = [...docs.notes, ...schemaNotes.filter((n) => !docs.notes.includes(n))];
  if (meta.deprecated) {
    const { since, removeIn, use } = meta.deprecated;
    notes.unshift(
      `Deprecated since ${since}${removeIn ? `, removed in ${removeIn}` : ""}${use ? `. Use ${use} instead` : ""}.`,
    );
  }
  return {
    ...summary,
    description: docs.description === docs.summary ? "" : docs.description,
    sideEffects: docs.sideEffects,
    notes,
    errors: docs.errors,
    ...(docs.idempotent === undefined ? {} : { idempotent: docs.idempotent }),
    authorization: {
      summary: authorization.summary,
      globalRules: authorization.globalRules,
      instance: authorization.instance.map((clause) => clause.text),
      ...(authorization.handlerNote ? { handlerNote: authorization.handlerNote } : {}),
    },
    inputEncoding: encoding,
    inputSchema,
    outputSchema,
    ...(exampleInput === undefined ? {} : { exampleInput }),
    ...(exampleOutput === undefined ? {} : { exampleOutput }),
    examples: docs.examples,
    requests: {
      url: requests.url,
      curl: requests.curl,
      fetch: requests.fetch,
      sdk: requests.sdk,
    },
    sdkCall: `client${/^[A-Za-z_$][\w$]*$/.test(entry.plugin) ? `.${entry.plugin}` : `["${entry.plugin}"]`}.${entry.procedure}(${inputSchema ? "input" : ""})`,
  };
}

export function buildOverview({
  entries,
  titleOf,
  baseUrl,
  keyPageUrl,
}: {
  entries: CatalogEntry[];
  titleOf: (pluginId: string) => string;
  baseUrl: string;
  keyPageUrl: string;
}): ApiOverview {
  const origin = trimTrailingSlashes(baseUrl);
  const keyPage = keyPageUrl.startsWith("/") ? `${origin}${keyPageUrl}` : keyPageUrl;
  const byPlugin = new Map<string, CatalogEntry[]>();
  for (const entry of entries) {
    byPlugin.set(entry.plugin, [...(byPlugin.get(entry.plugin) ?? []), entry]);
  }
  const plugins = [...byPlugin].map(([id, list]) => ({
    id,
    title: titleOf(id),
    version: list[0]?.version ?? 1,
    endpointCount: list.length,
    externalEndpointCount: list.filter((e) => isExternal(e.def.meta.userType)).length,
  }));
  return {
    title: "Checkstack REST API",
    baseUrl: origin,
    restBase: `${origin}/rest`,
    openApiUrl: `${origin}/api/openapi.json`,
    authentication: {
      scheme: "Bearer application key",
      header: "Authorization: Bearer ck_<application-id>_<secret>",
      createKeyAt: keyPage,
    },
    sections: API_OVERVIEW_SECTIONS.map((section) => ({
      ...section,
      body: renderOverviewText({ text: section.body, baseUrl: origin, keyPageUrl: keyPage }),
    })),
    errorCodes: STANDARD_ERROR_CODES,
    plugins,
    totals: {
      endpoints: entries.length,
      external: entries.filter((e) => isExternal(e.def.meta.userType)).length,
      deprecated: entries.filter((e) => e.def.meta.deprecated !== undefined).length,
    },
  };
}
