/**
 * Names for the ids a confirm card would otherwise print. Every generated write
 * tool goes through here: the ids of its input (and of the record it loaded)
 * are turned into the records' names, read AS THE CALLER, so a name the caller
 * may not read is never shown. An id that names nothing reads "Unknown <thing>".
 *
 * Which record an id field targets is decided in this order: the procedure's
 * `ai.names`, an `x-resource` hint, the `instanceAccess` of the procedure, then
 * the field name (`systemId` is a system). `scripts/ai-card-names.test.ts` fails
 * when a generated tool has an id field none of these covers.
 */
import {
  readPreviewPath,
  renderPreviewSummary,
  type AiNameSpec,
} from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import type { RpcClient } from "@checkstack/backend-api";
import { callPluginProcedure } from "./rpc-call";

/**
 * Field names whose value is meant to be read: ids of registered types
 * (a strategy, a node type, a delivery channel), not of records.
 */
const READABLE_FIELDS: ReadonlySet<string> = new Set([
  "actionId",
  "adapterId",
  "alertTypeId",
  "alertTypeIds",
  "chapterId",
  "collectorId",
  "entryId",
  "entryNodeId",
  "nodeId",
  "pluginId",
  "previousPluginId",
  "providerId",
  "routeId",
  "sourceTypeId",
  "strategyId",
  "targetTypeId",
  "tipId",
  "tipIds",
  "triggerId",
  "variantId",
  "voiceId",
]);

/** Auth records have no resource resolver: they are named from auth's own lists. */
const AUTH_LISTS = {
  "auth.users": "getUsers",
  "auth.teams": "getTeams",
  "auth.roles": "getRoles",
  "auth.applications": "getApplications",
} as const;
export const AUTH_RECORD_TYPES: readonly string[] = Object.keys(AUTH_LISTS);

const MAX_LABEL = 80;
/** An `args` path that stands for the id being named. */
const THE_ID = "$id";
/** What `pickResources` takes at once. */
const PICK_CHUNK = 100;

export interface NamingContext {
  pluginId: string;
  procedureKey: string;
  /** `ai.names` of the procedure. */
  names: Record<string, AiNameSpec> | undefined;
  /** Input path -> resource type, from the schema's `x-resource` hints. */
  hints: ReadonlyMap<string, string>;
  /** Input path -> resource type, from the procedure's `instanceAccess`. */
  targets: ReadonlyMap<string, string>;
  /** Every resource type that can be named, for matching field names. */
  resourceTypes: ReadonlySet<string>;
}

export function isIdField({ key }: { key: string }): boolean {
  return /^(id|ids)$|[a-z0-9](Id|Ids)$/.test(key);
}

const squash = (text: string) => text.toLowerCase().replaceAll(/[^a-z0-9]/g, "");

/** The resource type a field name points at (`sourceSystemId` -> `catalog.system`). */
function typeOfFieldName({
  key,
  pluginId,
  resourceTypes,
}: {
  key: string;
  pluginId: string;
  resourceTypes: ReadonlySet<string>;
}): string | undefined {
  // Whole words only: "resourceId" does not name a telemetry source.
  const parts = words(key).split(" ");
  const stems = new Set(parts.map((_, start) => squash(parts.slice(start).join(""))));
  if (stems.has("")) return undefined;
  let best: { noun: string; types: string[] } | undefined;
  for (const type of resourceTypes) {
    const resource = squash(type.slice(type.indexOf(".") + 1));
    const noun = AUTH_RECORD_TYPES.includes(type)
      ? resource.replace(/s$/, "")
      : resource;
    if (!stems.has(noun)) continue;
    if (!best || noun.length > best.noun.length) best = { noun, types: [type] };
    else if (noun.length === best.noun.length) best.types.push(type);
  }
  if (!best) return undefined;
  const own = best.types.find((type) => type.startsWith(`${pluginId}.`));
  if (own) return own;
  return best.types.length === 1 ? best.types[0] : undefined;
}

/** "sourceSystemIds" -> "source system". */
function words(text: string): string {
  return text
    .replace(/Ids?$/, "")
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll("-", " ")
    .toLowerCase()
    .trim();
}

function nounOf({
  key,
  spec,
  type,
  context,
}: {
  key: string;
  spec?: AiNameSpec;
  type?: string;
  context: NamingContext;
}): string {
  if (spec?.noun) return spec.noun;
  if (key !== "id" && key !== "ids") return words(key);
  if (type) return words(type.slice(type.indexOf(".") + 1)).replace(/s$/, "");
  // `deleteCallFlow` -> "call flow".
  return words(context.procedureKey.replace(/^[a-z]+/, "")) || "record";
}

/** How one input field is named; `undefined` when its value is not a record id. */
export type FieldNaming =
  | { kind: "readable" }
  | { kind: "internal" }
  | { kind: "resource"; type: string; noun: string }
  | { kind: "read"; spec: Extract<AiNameSpec, { read: unknown }>; noun: string }
  | { kind: "unclassified"; noun: string };

export function classifyField({
  path,
  sibling,
  context,
}: {
  /** Dotted input path without indexes. */
  path: string;
  /** Reads a field next to this one (for `resourceFrom`). */
  sibling: (field: string) => unknown;
  context: NamingContext;
}): FieldNaming | undefined {
  const key = path.slice(path.lastIndexOf(".") + 1);
  const spec = context.names?.[path];
  if (spec) {
    if ("readable" in spec) return { kind: "readable" };
    if ("internal" in spec) return { kind: "internal" };
    if ("read" in spec) {
      return { kind: "read", spec, noun: nounOf({ key, spec, context }) };
    }
    let type: string | undefined;
    if ("resource" in spec) type = spec.resource;
    else {
      const value = sibling(spec.resourceFrom);
      if (typeof value === "string") type = spec.types ? spec.types[value] : value;
    }
    const noun = nounOf({ key, spec, type, context });
    return type ? { kind: "resource", type, noun } : { kind: "unclassified", noun };
  }
  const hinted = context.hints.get(path) ?? context.targets.get(path);
  const isId = isIdField({ key });
  if (!hinted && (!isId || READABLE_FIELDS.has(key))) return undefined;
  // A nested plain `id` is a key inside the object being drafted (a step, a rule).
  if (!hinted && path !== key && (key === "id" || key === "ids")) return undefined;
  const type =
    hinted ??
    typeOfFieldName({
      key,
      pluginId: context.pluginId,
      resourceTypes: context.resourceTypes,
    });
  const noun = nounOf({ key, type, context });
  return type ? { kind: "resource", type, noun } : { kind: "unclassified", noun };
}

interface Reference {
  id: string;
  naming: Exclude<FieldNaming, { kind: "readable" }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Date);

/** Visit every id of a value; `replace` returns what the display copy shows. */
function walk({
  value,
  path,
  sibling,
  context,
  replace,
}: {
  value: unknown;
  path: string;
  sibling: (field: string) => unknown;
  context: NamingContext;
  replace: (reference: Reference) => string;
}): unknown {
  if (typeof value === "string") {
    if (path === "" || value === "") return value;
    const naming = classifyField({ path, sibling, context });
    return !naming || naming.kind === "readable" ? value : replace({ id: value, naming });
  }
  if (Array.isArray(value)) {
    return value.map((item) => walk({ value: item, path, sibling, context, replace }));
  }
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      walk({
        value: child,
        path: path === "" ? key : `${path}.${key}`,
        sibling: (field) => value[field],
        context,
        replace,
      }),
    ]),
  );
}

const shorten = (text: string) =>
  text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 3)}...` : text;

function labelOf({ item, template }: { item: unknown; template?: string }): string | undefined {
  if (template) {
    const text = renderPreviewSummary({ template, input: {}, current: item }).trim();
    return text === "" || text === "?" ? undefined : shorten(text);
  }
  for (const field of ["name", "title", "label", "displayName"]) {
    const value = readPreviewPath({ root: item, path: field });
    if (typeof value === "string" && value !== "") return shorten(value);
  }
  return undefined;
}

async function resourceNames({
  type,
  ids,
  rpcClient,
}: {
  type: string;
  ids: string[];
  rpcClient: RpcClient;
}): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (type in AUTH_LISTS) {
    const list = AUTH_LISTS[type as keyof typeof AUTH_LISTS];
    const result = await callPluginProcedure({
      rpcClient,
      pluginId: AuthApi.pluginId,
      procedureKey: list,
      input: list === "getUsers" ? { includeDisabled: true } : undefined,
    });
    for (const item of Array.isArray(result) ? result : []) {
      const id = readPreviewPath({ root: item, path: "id" });
      const name = labelOf({ item });
      if (typeof id === "string" && name) out.set(id, name);
    }
    return out;
  }
  const auth = rpcClient.forPlugin(AuthApi);
  for (let start = 0; start < ids.length; start += PICK_CHUNK) {
    // Caller-scoped: a name is only returned when the caller may read it.
    const { selected } = await auth.pickResources({
      resourceType: type,
      selectedIds: ids.slice(start, start + PICK_CHUNK),
      action: "read",
      query: "",
      limit: 1,
      offset: 0,
      excludeIds: [],
    });
    for (const { id, name } of selected) if (name) out.set(id, shorten(name));
  }
  return out;
}

async function readNames({
  spec,
  ids,
  input,
  pluginId,
  rpcClient,
}: {
  spec: Extract<AiNameSpec, { read: unknown }>;
  ids: string[];
  input: unknown;
  pluginId: string;
  rpcClient: RpcClient;
}): Promise<Map<string, string>> {
  const { procedure, plugin, args = {}, each, items, match = "id", label } = spec.read;
  const call = ({ from, key, input: callInput }: { from?: string; key: string; input: object }) =>
    callPluginProcedure({
      rpcClient,
      pluginId: from ?? pluginId,
      procedureKey: key,
      input: Object.keys(callInput).length === 0 ? undefined : callInput,
    });
  const read = async ({ id }: { id?: string }): Promise<unknown[]> => {
    const callArgs: Record<string, unknown> = {
      ...spec.read.input,
      ...Object.fromEntries(
        Object.entries(args).map(([field, path]) => [
          field,
          path === THE_ID ? id : readPreviewPath({ root: input, path }),
        ]),
      ),
    };
    const listed = async (extra: object) => {
      const result = await call({ from: plugin, key: procedure, input: { ...callArgs, ...extra } });
      const found = items ? readPreviewPath({ root: result, path: items }) : result;
      return Array.isArray(found) ? found : [found];
    };
    if (!each) return listed({});
    const owners = await call({ from: each.plugin, key: each.procedure, input: {} });
    const lists = await Promise.all(
      (Array.isArray(owners) ? owners : []).map((owner) =>
        // An owner the caller may not read contributes nothing.
        listed({ [each.arg]: readPreviewPath({ root: owner, path: "id" }) }).catch(() => []),
      ),
    );
    return lists.flat();
  };
  const out = new Map<string, string>();
  // A single-record read runs once per id, a list read once.
  const perId = Object.values(args).includes(THE_ID);
  const shared = perId ? undefined : await read({});
  await Promise.all(
    ids.map(async (id) => {
      const list = shared ?? (await read({ id }).catch(() => []));
      const item = list.find((candidate) => readPreviewPath({ root: candidate, path: match }) === id);
      const name = item === undefined ? undefined : labelOf({ item, template: label });
      if (name) out.set(id, name);
    }),
  );
  return out;
}

export interface NamedPreview {
  /** The input and the loaded record with every id replaced by its name. */
  input: unknown;
  current: unknown;
  /** The same names by id, for the card's rows and changes. */
  byId: Record<string, string>;
}

/** Replace every record id of a tool call (and of the record it changes) by its name. */
export async function namePreview({
  input,
  current,
  context,
  rpcClient,
}: {
  input: unknown;
  current: unknown;
  context: NamingContext;
  rpcClient: RpcClient;
}): Promise<NamedPreview> {
  // The loaded record's fields follow the field-name convention only.
  const recordContext: NamingContext = {
    ...context,
    names: undefined,
    hints: new Map(),
    targets: new Map(),
  };
  const groups = new Map<string, { naming: Reference["naming"]; ids: Set<string> }>();
  const references: Reference[] = [];
  const collect = (reference: Reference) => {
    references.push(reference);
    return reference.id;
  };
  const visit = ({
    value,
    of,
    replace,
  }: {
    value: unknown;
    of: NamingContext;
    replace: (reference: Reference) => string;
  }) => walk({ value, path: "", sibling: () => {}, context: of, replace });
  visit({ value: input, of: context, replace: collect });
  visit({
    value: current,
    of: recordContext,
    // A record's unknown field is left alone: only what can be named is replaced.
    replace: (reference) =>
      reference.naming.kind === "unclassified" ? reference.id : collect(reference),
  });

  for (const { id, naming } of references) {
    if (naming.kind === "unclassified" || naming.kind === "internal") continue;
    const groupKey =
      naming.kind === "resource" ? naming.type : JSON.stringify(naming.spec.read);
    const group = groups.get(groupKey) ?? { naming, ids: new Set<string>() };
    group.ids.add(id);
    groups.set(groupKey, group);
  }

  const found = new Map<string, string>();
  await Promise.all(
    [...groups.values()].map(async ({ naming, ids }) => {
      try {
        const names =
          naming.kind === "resource"
            ? await resourceNames({ type: naming.type, ids: [...ids], rpcClient })
            : naming.kind === "read"
              ? await readNames({
                  spec: naming.spec,
                  ids: [...ids],
                  input,
                  pluginId: context.pluginId,
                  rpcClient,
                })
              : new Map<string, string>();
        for (const [id, name] of names) found.set(id, name);
      } catch {
        // Not readable by this caller: shown as unknown, never as the id.
      }
    }),
  );

  const byId: Record<string, string> = {};
  for (const { id, naming } of references) {
    byId[id] =
      naming.kind === "internal"
        ? "(internal reference)"
        : (found.get(id) ?? `Unknown ${naming.noun}`);
  }
  const rename = ({ value, of }: { value: unknown; of: NamingContext }) =>
    visit({ value, of, replace: ({ id }) => byId[id] ?? id });
  return {
    input: rename({ value: input, of: context }),
    current: rename({ value: current, of: recordContext }),
    byId,
  };
}
