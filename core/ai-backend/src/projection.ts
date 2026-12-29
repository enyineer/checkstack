import { z } from "zod";
import {
  readPreviewPath,
  renderPreviewSummary,
  replaceAiToolPlaceholders,
  resolveProcedureGate,
  isMessageRef,
  type AiPreviewSpec,
  type Text,
} from "@checkstack/common";
import { computeFieldDiff, type AiToolTeamGate } from "@checkstack/ai-common";
import type {
  AccessRule,
  ProcedureWithMeta,
  AiProcedureExposure,
  ProcedureMetadata,
} from "@checkstack/common";
import { isContractProcedure } from "@orpc/contract";
import type { AnyContractProcedure } from "@orpc/contract";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { callPluginProcedure } from "./rpc-call";
import { validateToolInput } from "./tool-input";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import {
  collectRegistryConfigFields,
  validateRegistryConfigs,
  type RegistryConfigValidators,
} from "./registry-config-validation";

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
const DestructiveWhenSchema = z.custom<(input: unknown) => boolean>(
  (value) => typeof value === "function",
  "destructiveWhen must be a function",
);

/**
 * Runtime validation of a contract's `ai` metadata. The contract type already
 * constrains it, but the registry walks contracts loaded from runtime-installed
 * plugins, so the shape is verified (never trusted) before a tool is built.
 */
const PreviewSchema = z.object({
  summary: z.string().trim().min(1),
  current: z
    .object({
      procedure: z.string().min(1),
      args: z.record(z.string(), z.string()),
      match: z.object({ field: z.string(), input: z.string() }).optional(),
      notFound: z.string().trim().min(1),
    })
    .optional(),
  diff: z.record(z.string(), z.string()).optional(),
});

/** A required human label: a non-empty string or a message ref. */
const LabelSchema = z.union([
  z.string().trim().min(1),
  z.custom<Text>((value) => isMessageRef(value)),
]);

export const AiExposureSchema = z.union([
  z.object({
    label: LabelSchema,
    effect: AiEffectSchema,
    description: z.string().trim().min(1),
    id: z.string().min(1).optional(),
    transports: AiTransportsSchema.optional(),
    core: z.boolean().optional(),
    callAssistant: z.literal(true).optional(),
    projectResult: ProjectResultSchema.optional(),
    preview: PreviewSchema.optional(),
    destructiveWhen: DestructiveWhenSchema.optional(),
  }),
  z.object({ exclude: z.string().trim().min(1) }),
  z.object({ handTool: z.object({ id: z.string().trim().min(1) }) }),
]);

/** One procedure that is projected into a tool. */
export interface ProjectedToolSpec {
  pluginId: string;
  procedureKey: string;
  procedure: AnyContractProcedure;
  exposure: AiToolExposure;
}

/** A `handTool` declaration awaiting validation against the registered tools. */
export interface HandToolDeclaration {
  pluginId: string;
  procedureKey: string;
  /** The hand-authored tool name the contract says covers this procedure. */
  handTool: string;
}

/** A procedure whose `ai` metadata could not be used. */
export interface InvalidExposure {
  pluginId: string;
  procedureKey: string;
  reason: string;
}

export interface CollectedExposures {
  projections: ProjectedToolSpec[];
  handTools: HandToolDeclaration[];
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
  exposure: Pick<AiToolExposure, "id">;
}): string {
  return exposure.id ?? `${pluginId}.${procedureKey}`;
}

/**
 * Walk every plugin contract and sort each procedure's `ai` metadata into the
 * three outcomes: projected into a tool, covered by a hand-authored tool (typed
 * `handTool` ref), or
 * invalid (malformed metadata, or exposure declared on a procedure that is never
 * exposed). `exclude` procedures and procedures without `ai` produce nothing.
 */
export function collectContractExposures({
  contracts,
}: {
  contracts: ReadonlyMap<string, unknown>;
}): CollectedExposures {
  const out: CollectedExposures = { projections: [], handTools: [], invalid: [] };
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
      if ("handTool" in exposure) {
        out.handTools.push({
          pluginId,
          procedureKey,
          handTool: exposure.handTool.id,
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
      const previewProblem =
        "preview" in exposure && exposure.preview
          ? checkPreviewAgainstContract({
              preview: exposure.preview,
              contract: contract as Record<string, unknown>,
            })
          : undefined;
      if (previewProblem !== undefined) {
        out.invalid.push({ pluginId, procedureKey, reason: previewProblem });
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

/**
 * The preview's `current.procedure` must be a READ procedure of the same
 * contract, and every key of `current.args` a field of its input, so a renamed
 * procedure or field fails the surface guard (and logs at boot) instead of
 * failing at the first dry run.
 */
function checkPreviewAgainstContract({
  preview,
  contract,
}: {
  preview: AiPreviewSpec;
  contract: Record<string, unknown>;
}): string | undefined {
  if (preview.current === undefined) return undefined;
  const target = contract[preview.current.procedure];
  if (!isContractProcedure(target)) {
    return `ai.preview.current.procedure "${preview.current.procedure}" is not a procedure of this contract`;
  }
  const def = (target as unknown as { "~orpc": ProjectableProcedureDef })[
    "~orpc"
  ];
  if (def.meta?.operationType !== "query") {
    return `ai.preview.current.procedure "${preview.current.procedure}" must be a read (query) procedure`;
  }
  if (def.inputSchema !== undefined) {
    let properties: string[] | undefined;
    try {
      const json = z.toJSONSchema(def.inputSchema, {
        io: "input",
        unrepresentable: "any",
      }) as { properties?: Record<string, unknown> };
      properties = json.properties ? Object.keys(json.properties) : undefined;
    } catch {
      properties = undefined;
    }
    if (properties !== undefined) {
      for (const field of Object.keys(preview.current.args)) {
        if (!properties.includes(field)) {
          return `ai.preview.current.args names "${field}", which is not an input field of ${preview.current.procedure}`;
        }
      }
    }
  }
  return undefined;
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
  if (gate.kind === "noRule" || gate.kind === "global") return undefined;
  const rule = gate.accessRule;
  return {
    ruleId: rule.qualifiedId,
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
  registryValidators,
}: {
  procedure: AnyContractProcedure;
  pluginId: string;
  procedureKey: string;
  exposure: AiToolExposure;
  /** Contract version the tool calls (the plugin's current version; default 1). */
  apiVersion?: number;
  /**
   * Validators of the opaque plugin configs (`registryConfig` markers) the
   * dry run checks against the part schema. Absent: those configs are only
   * checked as objects.
   */
  registryValidators?: RegistryConfigValidators;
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
    rule.qualifiedId,
  );
  const plan = planProjectedInput({ schema: def.inputSchema });
  const input = plan.schema;
  const destructiveWhen =
    exposure.effect === "read" ? undefined : exposure.destructiveWhen;
  const teamGate = deriveTeamGate({ procedure });

  const tool: RegisteredAiTool = {
    id: projectedToolName({ pluginId, procedureKey, exposure }),
    description: def.meta?.deprecated
      ? `DEPRECATED, avoid this tool${def.meta.deprecated.use ? ` and use ${def.meta.deprecated.use} instead` : ""}. ${exposure.description}`
      : exposure.description,
    label: exposure.label,
    effect: exposure.effect,
    // The contract's check sees the procedure's own input, not the wrapper.
    destructiveWhen: destructiveWhen
      ? (toolInput) =>
          destructiveWhen(unwrapProjectedInput({ plan, input: toolInput }))
      : undefined,
    input,
    output: def.outputSchema,
    requiredAccessRules,
    teamGate,
    interactiveOnly: def.meta?.interactiveOnly,
    transports: exposure.transports,
    core: exposure.core,
    callAssistant: exposure.effect === "read" ? exposure.callAssistant : undefined,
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
    const preview = exposure.preview;
    // Only an object input keeps its paths (a wrapped value has no config).
    const registryConfigFields =
      plan.kind === "object"
        ? collectRegistryConfigFields({ schema: def.inputSchema })
        : [];
    tool.dryRun = async ({ input: toolInput, rpcClient }) => {
      const validated = validateToolInput({ schema: input, input: toolInput });
      if (!validated.success) {
        throw new ToolValidationError({
          message: `Invalid input for ${pluginId}.${procedureKey}.`,
          issues: validated.issues,
        });
      }
      if (registryValidators && registryConfigFields.length > 0) {
        const configIssues = await validateRegistryConfigs({
          fields: registryConfigFields,
          input: validated.data,
          validators: registryValidators,
        });
        if (configIssues.length > 0) {
          throw new ToolValidationError({
            message: `Invalid config for ${pluginId}.${procedureKey}.`,
            issues: configIssues,
          });
        }
      }
      if (preview === undefined) {
        return {
          summary: firstSentence(exposure.description),
          payload: validated.data,
        };
      }
      const current =
        preview.current === undefined
          ? undefined
          : await loadCurrent({
              current: preview.current,
              input: validated.data,
              rpcClient,
              pluginId,
              apiVersion,
            });
      return {
        summary: renderPreviewSummary({
          template: preview.summary,
          input: validated.data,
          current,
        }),
        payload: validated.data,
        diff: buildPreviewDiff({
          diff: preview.diff,
          input: validated.data,
          current,
        }),
      };
    };
  }
  return tool;
}

/**
 * Load the object a mutating call changes (through the user-scoped client, so a
 * caller who cannot read it gets the same "not found" as everyone else), for the
 * confirm card's name and before -> after diff.
 */
async function loadCurrent({
  current,
  input,
  rpcClient,
  pluginId,
  apiVersion,
}: {
  current: NonNullable<AiPreviewSpec["current"]>;
  input: unknown;
  rpcClient: Parameters<typeof callPluginProcedure>[0]["rpcClient"];
  pluginId: string;
  apiVersion?: number;
}): Promise<unknown> {
  const args = Object.fromEntries(
    Object.entries(current.args).map(([field, path]) => [
      field,
      readPreviewPath({ root: input, path }),
    ]),
  );
  const result = await callPluginProcedure({
    rpcClient,
    pluginId,
    procedureKey: current.procedure,
    apiVersion,
    input: Object.keys(args).length === 0 ? undefined : args,
  });
  const found =
    current.match !== undefined && Array.isArray(result)
      ? result.find(
          (item: unknown) =>
            readPreviewPath({ root: item, path: current.match?.field ?? "" }) ===
            readPreviewPath({ root: input, path: current.match?.input ?? "" }),
        )
      : result;
  if (found === undefined || found === null) {
    throw new Error(current.notFound);
  }
  return found;
}

/** before -> after over the declared fields; a field the call omits keeps its current value. */
function buildPreviewDiff({
  diff,
  input,
  current,
}: {
  diff: Record<string, string> | undefined;
  input: unknown;
  current: unknown;
}) {
  if (diff === undefined) return;
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const [field, inputPath] of Object.entries(diff)) {
    const existing = readPreviewPath({ root: current, path: field });
    const next = readPreviewPath({ root: input, path: inputPath });
    before[field] = existing;
    after[field] = next === undefined ? existing : next;
  }
  return computeFieldDiff({ before, after });
}
