import {
  countLabel,
  type InstanceAccess,
  type PluginErrorCode,
} from "@checkstack/common";
import { auditContractInputBounds, pluginError } from "@checkstack/common/host";
import type { AnyContractRouter } from "@orpc/contract";
import { z } from "zod";

/** One broken contract rule: what is wrong and how to fix it. */
export interface ContractIssue {
  code: PluginErrorCode;
  message: string;
}

interface ProcedureMeta {
  access?: ReadonlyArray<{
    id: string;
    pluginId?: string;
    resource?: string;
    qualifiedId?: string;
  }>;
  instanceAccess?: InstanceAccess;
}

interface ContractProcedure {
  name: string;
  meta: ProcedureMeta;
  inputSchema: unknown;
}

function proceduresOf(contract: AnyContractRouter): ContractProcedure[] {
  return Object.entries(contract as Record<string, unknown>).flatMap(
    ([name, procedure]) => {
      if (typeof procedure !== "object" || procedure === null) return [];
      const data = (procedure as Record<string, unknown>)["~orpc"] as
        | { meta?: ProcedureMeta; inputSchema?: unknown }
        | undefined;
      return data
        ? [{ name, meta: data.meta ?? {}, inputSchema: data.inputSchema }]
        : [];
    },
  );
}

/** Every access rule a contract names must be registered by the plugin owning it. */
function accessRuleIssues({
  pluginId,
  contract,
  registeredRuleIds,
}: {
  pluginId: string;
  contract: AnyContractRouter;
  registeredRuleIds: ReadonlySet<string>;
}): ContractIssue[] {
  return proceduresOf(contract).flatMap(({ name, meta }) =>
    (meta.access ?? []).flatMap((rule): ContractIssue[] => {
      // Qualified by the rule's OWNING plugin: a contract may reference another
      // plugin's registered rule.
      const owner = rule.pluginId ?? pluginId;
      const qualifiedId = `${owner}.${rule.id}`;
      if (registeredRuleIds.has(qualifiedId)) return [];
      return [
        {
          code: "CSP401",
          message:
            `Plugin '${pluginId}' procedure '${name}' uses the unregistered access rule '${qualifiedId}'. ` +
            `Register its resource with env.registerResource, or the rule with env.registerAccessRules, in plugin '${owner}'.`,
        },
      ];
    }),
  );
}

/**
 * Every string and array in a procedure's input carries a `.max()`, so no
 * endpoint accepts an unbounded payload.
 */
function inputBoundIssues({
  pluginId,
  contract,
}: {
  pluginId: string;
  contract: AnyContractRouter;
}): ContractIssue[] {
  return auditContractInputBounds({ contract }).map(({ procedure, issue }) => ({
    code: "CSP404",
    message: `Plugin '${pluginId}' procedure '${procedure}' input is unbounded: ${issue}. Give every string and array of the input a .max().`,
  }));
}

/**
 * The input paths an `instanceAccess` mode reads, by the option naming them.
 * The middleware fails CLOSED when a path does not resolve, so a typo would
 * deny every call; reporting it here surfaces it before any call.
 */
function inputPathsOf(
  access: InstanceAccess,
): Array<{ option: string; path: string }> {
  switch (access.by) {
    case "id": {
      return [{ option: "idParam", path: access.idParam }];
    }
    case "object": {
      return [
        { option: "typeParam", path: access.typeParam },
        { option: "idParam", path: access.idParam },
      ];
    }
    case "bulk": {
      return [{ option: "idsParam", path: access.idsParam }];
    }
    case "create": {
      return [
        { option: "teamIdParam", path: access.teamIdParam ?? "teamId" },
        ...(access.parent
          ? [{ option: "parent.idParam", path: access.parent.idParam }]
          : []),
      ];
    }
    case "parent": {
      return [{ option: "idParam", path: access.idParam }];
    }
    default: {
      return [];
    }
  }
}

/**
 * What the types cannot check about a procedure's `instanceAccess`: its input
 * paths exist, and a `listFilter` procedure names exactly one rule (the handler
 * receives one read scope).
 */
function instanceAccessIssues({
  pluginId,
  contract,
}: {
  pluginId: string;
  contract: AnyContractRouter;
}): ContractIssue[] {
  const issues: ContractIssue[] = [];
  for (const { name, meta, inputSchema } of proceduresOf(contract)) {
    const access = meta.instanceAccess;
    if (!access) continue;
    for (const { option, path } of inputPathsOf(access)) {
      if (resolveInputPath({ schema: inputSchema, path }) !== "missing") continue;
      issues.push({
        code: "CSP402",
        message:
          `Plugin '${pluginId}' procedure '${name}' instanceAccess.${option} "${path}" does not exist in the procedure's input schema. ` +
          `The value is read from the input, so every team-scoped call would be denied. Fix ${option}, or add the field to .input(...).`,
      });
    }
    if (access.by === "listFilter") {
      const count = meta.access?.length ?? 0;
      if (count !== 1) {
        issues.push({
          code: "CSP403",
          message:
            `Plugin '${pluginId}' procedure '${name}' declares instanceAccess { by: "listFilter" } with ` +
            `${countLabel({ count, singular: "access rule" })}. Name exactly one rule in access: the handler receives a single read scope.`,
        });
      }
    }
  }
  return issues;
}

/**
 * Modes that authorize through the grants of ANOTHER type (a parent, or the
 * type named in the input), or not through grants at all.
 */
const ELSEWHERE_SCOPED: ReadonlySet<InstanceAccess["by"]> = new Set([
  "global",
  "parent",
  "parentRecord",
  "object",
]);

/**
 * A type the plugin's own contract lets teams be granted access to must be
 * registered with `env.registerResource`: that is where its name resolver
 * lives, without which nobody can pick or read the resource when sharing it.
 */
function resourceIssues({
  pluginId,
  contract,
  registeredResourceTypes,
}: {
  pluginId: string;
  contract: AnyContractRouter;
  registeredResourceTypes: ReadonlySet<string>;
}): ContractIssue[] {
  const missing = new Map<string, string>();
  for (const { name, meta } of proceduresOf(contract)) {
    const mode = meta.instanceAccess?.by;
    if (!mode || ELSEWHERE_SCOPED.has(mode)) continue;
    for (const rule of meta.access ?? []) {
      if ((rule.pluginId ?? pluginId) !== pluginId || !rule.resource) continue;
      const type = `${pluginId}.${rule.resource}`;
      if (!registeredResourceTypes.has(type) && !missing.has(type)) {
        missing.set(type, name);
      }
    }
  }
  return [...missing].map(([type, procedure]) => ({
    code: "CSP410",
    message:
      `Plugin '${pluginId}' team-scopes '${type}' (procedure '${procedure}') but never registers that resource. ` +
      `Call env.registerResource({ resource }) in register() and provide({ resolver }) in init, so teams can find it by name.`,
  }));
}

/**
 * Every rule a plugin's contract must meet, in one list. The host runs it on
 * EVERY plugin right after its `init`, whether the plugin was loaded at boot,
 * installed into a running instance or started by the dev server;
 * `createTestPlugin` runs the same function.
 */
export function validatePluginContract({
  pluginId,
  contract,
  registeredRuleIds,
  registeredResourceTypes,
  auditInputBounds = true,
}: {
  pluginId: string;
  contract: AnyContractRouter;
  /** Qualified ids (`<pluginId>.<rule>`) of every registered access rule. */
  registeredRuleIds: ReadonlySet<string>;
  /** Types (`<pluginId>.<noun>`) registered with `env.registerResource`. */
  registeredResourceTypes: ReadonlySet<string>;
  /** Skip only for a contract whose bounds a CI check already covers. */
  auditInputBounds?: boolean;
}): ContractIssue[] {
  return [
    ...accessRuleIssues({ pluginId, contract, registeredRuleIds }),
    ...instanceAccessIssues({ pluginId, contract }),
    ...(auditInputBounds ? inputBoundIssues({ pluginId, contract }) : []),
    ...resourceIssues({ pluginId, contract, registeredResourceTypes }),
  ];
}

/** Throw one error listing every issue, coded with the first one's rule. */
export function assertNoContractIssues({
  pluginId,
  issues,
}: {
  pluginId: string;
  issues: readonly ContractIssue[];
}): void {
  const [first] = issues;
  if (!first) return;
  throw pluginError({
    code: first.code,
    message:
      issues.length === 1
        ? first.message
        : `Plugin '${pluginId}' has ${issues.length} contract problems:\n${issues
            .map((issue) => `- ${issue.message} [${issue.code}]`)
            .join("\n")}`,
  });
}

/**
 * Whether a dotted input path is reachable inside a zod input schema.
 * `"unknown"` when the schema cannot be introspected (a union, a record, a
 * transform), so the caller never reports a false positive.
 */
function resolveInputPath({
  schema,
  path,
}: {
  schema: unknown;
  path: string;
}): "present" | "missing" | "unknown" {
  let current = schema;
  for (const segment of path.split(".")) {
    current = unwrap(current);
    if (!(current instanceof z.ZodObject)) return "unknown";
    const shape = current.shape as Record<string, unknown>;
    if (!(segment in shape)) return "missing";
    current = shape[segment];
  }
  return "present";
}

/** Peel shape-preserving wrappers (optional, nullable, default). */
function unwrap(schema: unknown): unknown {
  let current = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault
  ) {
    current =
      current instanceof z.ZodDefault
        ? current.def.innerType
        : current.unwrap();
  }
  return current;
}
