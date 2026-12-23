import { pluginError } from "./plugin-errors";
import { oc } from "@orpc/contract";
import type { ContractProcedureBuilder } from "@orpc/contract";
import type { Schema, ErrorMap } from "@orpc/contract";
import type {
  ProcedureMetaInput,
  ResolvedProcedureMeta,
} from "./types";
import type { InstanceAccess, ResourceAccessRule } from "./access-utils";

/**
 * Compile-time RLAC guard: a `public` / `authenticated` / `user` procedure whose
 * `access` names a team-scopable rule (minted by `defineResource`) MUST declare
 * `instanceAccess` (use `{ by: "global" }` for a deliberate opt-out). Anything
 * else needs nothing extra. `service` / `anonymous` procedures bypass instance
 * checks entirely, so they are exempt.
 */
export type RequireInstanceAccess<TMeta> = TMeta extends {
  userType: "service" | "anonymous";
}
  ? unknown
  : TMeta extends { access: ReadonlyArray<infer Rule> }
    ? Extract<Rule, ResourceAccessRule> extends never
      ? unknown
      : { instanceAccess: InstanceAccess }
    : unknown;

/**
 * Return type of proc() that preserves the operationType in the type system.
 * This extends ContractProcedureBuilder but with our specific ProcedureMetadata.
 */
export type TypedContractProcedureBuilder<TMeta extends Record<string, unknown>> =
  ContractProcedureBuilder<
    Schema<unknown, unknown>,
    Schema<unknown, unknown>,
    ErrorMap,
    TMeta
  >;

/**
 * Creates an oRPC procedure builder with required metadata.
 * All procedures MUST provide userType, access and an `ai` exposure (or `docs`).
 * The operation (query vs mutation) derives from `ai.effect`; only an `exclude` /
 * `handTool` / service / anonymous procedure states `operationType` itself.
 *
 * The return type preserves the derived operationType in the generic parameter,
 * enabling type-safe hook selection (useQuery vs useMutation) in usePluginClient.
 *
 * REST shape (via `/rest/:pluginId/*` mounted with oRPC's OpenAPIHandler):
 * queries default to HTTP `GET` (input encoded into the URL as bracket-notation
 * query params, e.g. `?ids[0]=a&ids[1]=b`); mutations default to `POST` with the
 * input as the JSON body.
 *
 * Override the method by chaining `.route({ method: "..." })` after
 * `proc({...})`. The repo convention is:
 *   - `create*` / `add*`              → `POST`   (default for mutations)
 *   - `update*`                       → `PATCH`  (partial updates)
 *   - `delete*` / `remove*`           → `DELETE`
 *   - `getBulk*` and any query with   → `POST`   (avoid URL-length limits;
 *     a large array input                         no automatic GET→POST fallback
 *                                                 in `@orpc/openapi@1.13.x`)
 *
 * Constraint to know about: when method is `GET` (the default for queries),
 * the input schema must be an `object`, `any`, or `unknown` — never a bare
 * scalar like `z.string()`. GET has no field name to attach a top-level scalar
 * to in a query string, so oRPC's OpenAPI generator throws at boot. Wrap the
 * input in an object (`z.object({ id: z.string() })`) or, if the existing call
 * sites can't be migrated, override the method to `POST`.
 *
 * @example
 * ```typescript
 * import { proc } from "@checkstack/common";
 * import { ItemSchema, CreateItemSchema } from "./schemas";
 * import { myAccess } from "./access";
 *
 * export const myContract = {
 *   // GET /rest/myplugin/getItems (effect "read" => query)
 *   getItems: proc({
 *     userType: "public",
 *     access: [myAccess.item.read],
 *     ai: { label: "List items", effect: "read", description: "List the items." },
 *   }).output(z.array(ItemSchema)),
 *
 *   // POST /rest/myplugin/createItem (effect "mutate" => mutation; the AI tool
 *   // and its dry-run confirm card are generated from this declaration)
 *   createItem: proc({
 *     userType: "authenticated",
 *     access: [myAccess.item.manage],
 *     ai: {
 *       label: "Create item",
 *       effect: "mutate",
 *       description: "Create an item.",
 *       preview: { summary: 'Create item "{input.name}".' },
 *     },
 *   })
 *     .input(CreateItemSchema)
 *     .output(ItemSchema),
 *
 *   // POST /rest/myplugin/getBulkItems: a bulk query overrides the default GET
 *   // because `ids` can be too long for a query string.
 *   getBulkItems: proc({
 *     userType: "public",
 *     access: [myAccess.item.read],
 *     ai: { label: "Load items by id", effect: "read", description: "Load several items by id." },
 *   })
 *     .route({ method: "POST" })
 *     .input(z.object({ ids: z.array(z.string()) })),
 *
 *   // No AI effect to derive from (excluded, or a hand tool covers it):
 *   // state the operation yourself.
 *   purgeCache: proc({
 *     userType: "user",
 *     operationType: "mutation",
 *     access: [myAccess.item.manage],
 *     ai: { exclude: "Operational maintenance, not for agents." },
 *     docs: { summary: "Purge the cache" },
 *   }),
 * };
 * ```
 */
export function proc<TMeta extends ProcedureMetaInput>(
  meta: TMeta & RequireInstanceAccess<TMeta>,
): TypedContractProcedureBuilder<ResolvedProcedureMeta<TMeta>> {
  const operationType = resolveOperationType(meta);
  const resolved = { ...meta, operationType };
  return oc.$meta(resolved).route({
    method: operationType === "query" ? "GET" : "POST",
  }) as unknown as TypedContractProcedureBuilder<ResolvedProcedureMeta<TMeta>>;
}

/**
 * The operation of a procedure: an explicit `operationType` (required where
 * there is no AI effect to derive from, or for a read-effect POST), otherwise
 * `read` -> query and `mutate` / `destructive` -> mutation.
 */
export function resolveOperationType(
  meta: Pick<ProcedureMetaInput, "operationType" | "ai">,
): "query" | "mutation" {
  if (meta.operationType !== undefined) return meta.operationType;
  const ai = meta.ai;
  if (ai !== undefined && "effect" in ai) {
    return ai.effect === "read" ? "query" : "mutation";
  }
  throw pluginError({ code: "CSP315", message: "proc(): `operationType` is required when `ai` has no `effect` (exclude / handTool) and for service / anonymous procedures." });
}
