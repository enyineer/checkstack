import { z } from "zod";
import {
  qualifyAccessRuleId,
  replaceAiToolPlaceholders,
  resolveProcedureGate,
} from "@checkstack/common";
import type { AiToolTeamGate } from "@checkstack/ai-common";
import type {
  AccessRule,
  ProcedureWithMeta,
  AiProcedureExposure,
  ProcedureMetadata,
} from "@checkstack/common";
import { isContractProcedure } from "@orpc/contract";
import type { AnyContractProcedure } from "@orpc/contract";
import type { RegisteredAiTool } from "./tool-registry";
import { callPluginProcedure } from "./rpc-call";
import { validateToolInput } from "./tool-input";
import { ToolValidationError } from "./propose-apply/validation-error";

/** The `effect` variant of {@link AiProcedureExposure}: a procedure that becomes a tool. */
export type AiToolExposure = Extract<AiProcedureExposure, { effect: unknown }>;

/**
 * Subset of a contract procedure's `~orpc` def that the projection reads. The
 * full def is typed by oRPC; only what the projection touches is narrowed so it
 * never depends on undocumented internals.
 */
interface ProjectableProcedureDef {
  meta?: Partial<ProcedureMetadata>;
  inputSchema?: z.ZodType<unknown>;
  outputSchema?: z.ZodType<unknown>;
}

const AiEffectSchema = z.enum(["read", "mutate", "destructive"]);
const AiTransportsSchema = z.array(z.enum(["chat", "mcp", "automation"]));
const ProjectResultSchema = z.custom<(output: unknown) => unknown>(
  (value) => typeof value === "function",
  "projectResult must be a function",
);

/**
 * Runtime validation of a contract's `ai` metadata. The contract type already
 * constrains it, but the registry walks contracts loaded from runtime-installed
 * plugins, so the shape is verified (never trusted) before a tool is built.
 */
export const AiExposureSchema = z.union([
  z.object({
    effect: AiEffectSchema,
    description: z.string().trim().min(1),
    name: z.string().min(1).optional(),
    transports: AiTransportsSchema.optional(),
    core: z.boolean().optional(),
    projectResult: ProjectResultSchema.optional(),
  }),
  z.object({ exclude: z.string().trim().min(1) }),
  z.object({ coveredBy: z.string().trim().min(1) }),
]);

/** One procedure that is projected into a tool. */
export interface ProjectedToolSpec {
  pluginId: string;
  procedureKey: string;
  procedure: AnyContractProcedure;
  exposure: AiToolExposure;
}

/** A `coveredBy` declaration awaiting validation against the registered tools. */
export interface CoveredByDeclaration {
  pluginId: string;
  procedureKey: string;
  /** The hand-authored tool name the contract says covers this procedure. */
  coveredBy: string;
}

/** A procedure whose `ai` metadata could not be used. */
export interface InvalidExposure {
  pluginId: string;
  procedureKey: string;
  reason: string;
}

export interface CollectedExposures {
  projections: ProjectedToolSpec[];
  coveredBy: CoveredByDeclaration[];
  invalid: InvalidExposure[];
}

/** The tool name a projected procedure registers under (before provider-safe mapping). */
export function projectedToolName({
  pluginId,
  procedureKey,
  exposure,
}: {
  pluginId: string;
  procedureKey: string;
  exposure: Pick<AiToolExposure, "name">;
}): string {
  return exposure.name ?? `${pluginId}.${procedureKey}`;
}

/**
 * Walk every plugin contract and sort each procedure's `ai` metadata into the
 * three outcomes: projected into a tool, covered by a hand-authored tool, or
 * invalid (malformed metadata, or exposure declared on a procedure that is never
 * exposed). `exclude` procedures and procedures without `ai` produce nothing.
 */
export function collectContractExposures({
  contracts,
}: {
  contracts: ReadonlyMap<string, unknown>;
}): CollectedExposures {
  const out: CollectedExposures = { projections: [], coveredBy: [], invalid: [] };
  for (const [pluginId, contract] of contracts) {
    if (typeof contract !== "object" || contract === null) continue;
    for (const [procedureKey, procedure] of Object.entries(contract)) {
      if (!isContractProcedure(procedure)) continue;
      const meta = (
        procedure as unknown as { "~orpc": ProjectableProcedureDef }
      )["~orpc"].meta;
      const rawAi = (meta as { ai?: unknown } | undefined)?.ai;
      if (rawAi === undefined) continue;

      const parsed = AiExposureSchema.safeParse(rawAi);
      if (!parsed.success) {
        out.invalid.push({
          pluginId,
          procedureKey,
          reason: `malformed ai metadata: ${parsed.error.message}`,
        });
        continue;
      }
      const exposure = parsed.data;
      if ("exclude" in exposure) continue;
      if ("coveredBy" in exposure) {
        out.coveredBy.push({
          pluginId,
          procedureKey,
          coveredBy: exposure.coveredBy,
        });
        continue;
      }
      if (meta?.userType === "service" || meta?.userType === "anonymous") {
        out.invalid.push({
          pluginId,
          procedureKey,
          reason: `a ${meta.userType} procedure is never exposed as a tool`,
        });
        continue;
      }
      out.projections.push({
        pluginId,
        procedureKey,
        procedure,
        // The parsed value is the validated copy of the contract's own object.
        exposure: exposure as AiToolExposure,
      });
    }
  }
  return out;
}

/** Name of the single field a wrapped (non-object) procedure input travels in. */
export const WRAPPED_INPUT_FIELD = "value";

/**
 * How a procedure's input is exposed to a model.
 *
 * Providers and MCP require a tool's arguments to be a JSON OBJECT. Most
 * procedures take an object, but some take a bare string (`deleteRole(id)`) or
 * nothing at all (`z.void()`), which would serialize as a non-object schema.
 * Those are wrapped: a bare value travels as `{ value }` and is unwrapped
 * before the call; a void input becomes an empty object and the call gets
 * `undefined`. An object input is used as is.
 */
export type ProjectedInputPlan =
  | { kind: "object"; schema: z.ZodType<unknown> }
  | { kind: "wrapped"; schema: z.ZodType<unknown> }
  | { kind: "void"; schema: z.ZodType<unknown> };

function jsonSchemaType(schema: z.ZodType<unknown>): unknown {
  try {
    return (
      z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as {
        type?: unknown;
      }
    ).type;
  } catch {
    return undefined;
  }
}

export function planProjectedInput({
  schema,
}: {
  schema: z.ZodType<unknown> | undefined;
}): ProjectedInputPlan {
  if (schema === undefined) {
    return { kind: "void", schema: z.object({}) as z.ZodType<unknown> };
  }
  const type = jsonSchemaType(schema);
  if (type === "object") return { kind: "object", schema };
  let nothing: unknown;
  const acceptsNothing = schema.safeParse(nothing).success;
  if (type === undefined && acceptsNothing) {
    return { kind: "void", schema: z.object({}) as z.ZodType<unknown> };
  }
  return {
    kind: "wrapped",
    schema: z.object({
      [WRAPPED_INPUT_FIELD]: schema.describe(
        schema.description ??
          "The single value this operation takes (for example the id).",
      ),
    }) as z.ZodType<unknown>,
  };
}

/** The value to hand to the procedure for the (already validated) tool input. */
export function unwrapProjectedInput({
  plan,
  input,
}: {
  plan: ProjectedInputPlan;
  input: unknown;
}): unknown {
  if (plan.kind === "void") return undefined;
  if (plan.kind === "wrapped") {
    return (input as Record<string, unknown> | undefined)?.[
      WRAPPED_INPUT_FIELD
    ];
  }
  return input;
}

/** First sentence of a description, for the generic dry-run summary. */
function firstSentence(description: string): string {
  const flattened = replaceAiToolPlaceholders({
    text: description,
    replace: ({ name }) => name,
  })
    .replaceAll(/\s+/g, " ")
    .trim();
  const end = flattened.search(/[.!?](\s|$)/);
  return end === -1 ? flattened : flattened.slice(0, end + 1);
}

/**
 * Build a {@link RegisteredAiTool} from a contract procedure and its `ai`
 * exposure. Nothing is duplicated: the input and output schemas are the
 * procedure's own zod schemas, and `requiredAccessRules` is its qualified
 * `meta.access` - the same ids `autoAuthMiddleware` enforces.
 *
 * The tool's `execute` re-enters the live router through the USER-SCOPED client
 * the executor supplies, so handler authz (including team scoping) always
 * applies. Mutating and destructive tools get a generic `dryRun` that
 * zod-validates the input and previews the validated payload; a plugin that
 * wants a richer diff authors a hand-authored tool instead.
 */
/**
 * The team-grant gate of a procedure, derived from its contract exactly as the
 * frontend derives its button gate (`resolveProcedureGate`). Undefined for
 * global-only procedures, whose tool needs the global rule.
 */
export function deriveTeamGate({
  procedure,
}: {
  procedure: AnyContractProcedure;
}): AiToolTeamGate | undefined {
  const rules = (procedure as unknown as { "~orpc": ProjectableProcedureDef })[
    "~orpc"
  ].meta?.access;
  if (!rules || rules.length === 0) return undefined;
  const gate = resolveProcedureGate({
    procedure: procedure as unknown as ProcedureWithMeta,
  });
  if (gate.kind === "global") return undefined;
  const rule = gate.accessRule;
  return {
    ruleId: qualifyAccessRuleId({ pluginId: rule.pluginId }, rule),
    objectType: gate.objectType,
    action: gate.action,
  };
}

export function buildProjectedTool({
  procedure,
  pluginId,
  procedureKey,
  exposure,
  apiVersion,
}: {
  procedure: AnyContractProcedure;
  pluginId: string;
  procedureKey: string;
  exposure: AiToolExposure;
  /** Contract version the tool calls (the plugin's current version; default 1). */
  apiVersion?: number;
}): RegisteredAiTool {
  if (!isContractProcedure(procedure)) {
    throw new Error(
      `Cannot project ${pluginId}.${procedureKey}: value is not an oRPC contract procedure.`,
    );
  }
  const def = (procedure as unknown as { "~orpc": ProjectableProcedureDef })[
    "~orpc"
  ];
  const accessRules: AccessRule[] = def.meta?.access ?? [];
  const requiredAccessRules = accessRules.map((rule) =>
    qualifyAccessRuleId({ pluginId }, rule),
  );
  const plan = planProjectedInput({ schema: def.inputSchema });
  const input = plan.schema;
  const teamGate = deriveTeamGate({ procedure });

  const tool: RegisteredAiTool = {
    name: projectedToolName({ pluginId, procedureKey, exposure }),
    description: def.meta?.deprecated
      ? `DEPRECATED, avoid this tool${def.meta.deprecated.use ? ` and use ${def.meta.deprecated.use} instead` : ""}. ${exposure.description}`
      : exposure.description,
    effect: exposure.effect,
    input,
    output: def.outputSchema,
    requiredAccessRules,
    teamGate,
    transports: exposure.transports,
    core: exposure.core,
    projectResult: exposure.projectResult,
    execute: ({ input: toolInput, rpcClient }) =>
      callPluginProcedure({
        rpcClient,
        pluginId,
        procedureKey,
        apiVersion,
        input: unwrapProjectedInput({ plan, input: toolInput }),
      }),
  };

  if (exposure.effect !== "read") {
    tool.dryRun = ({ input: toolInput }) => {
      const validated = validateToolInput({ schema: input, input: toolInput });
      if (!validated.success) {
        throw new ToolValidationError(
          `Invalid input for ${pluginId}.${procedureKey}.`,
          validated.issues,
        );
      }
      return Promise.resolve({
        summary: firstSentence(exposure.description),
        payload: validated.data,
      });
    };
  }
  return tool;
}
