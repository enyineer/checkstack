/**
 * Pure helpers shared by `checkstack-scripts doctor` and the monorepo CI guards
 * (`check:ai-exposure`, `check:manage-capabilities`): find the procedures a
 * loaded `*-common` module exports and derive what the backend team-scopes.
 *
 * No file-system access: callers load the modules and pass them in.
 */
import {
  qualifyResourceType,
  type AccessRule,
  type ProcedureMetadata,
} from "@checkstack/common";

/** A loaded module: export name -> exported value. */
export type LoadedModule = Record<string, unknown>;

/** The metadata of one contract procedure, as far as the audits read it. */
export type ProcedureMeta = Pick<
  ProcedureMetadata,
  "userType" | "ai" | "operationType"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Read `proc["~orpc"].meta` when it looks like a procedure's metadata. */
export function procedureMeta({
  procedure,
}: {
  procedure: unknown;
}): ProcedureMeta | undefined {
  if (!isRecord(procedure)) return undefined;
  const orpc = procedure["~orpc"];
  if (!isRecord(orpc) || !isRecord(orpc.meta)) return undefined;
  const meta = orpc.meta;
  if (typeof meta.userType !== "string") return undefined;
  return meta as unknown as ProcedureMeta;
}

/** Collect `key -> meta` for every procedure in a (possibly nested) contract. */
function collectProcedures({
  value,
  prefix,
  into,
}: {
  value: unknown;
  prefix: string;
  into: Map<string, ProcedureMeta>;
}): void {
  const meta = procedureMeta({ procedure: value });
  if (meta) {
    into.set(prefix, meta);
    return;
  }
  if (!isRecord(value) || Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    collectProcedures({
      value: child,
      prefix: prefix ? `${prefix}.${key}` : key,
      into,
    });
  }
}

/**
 * Every procedure a module exports (contract exports, nested routers included),
 * keyed `<exportName>.<procedure>`. The same contract is often re-exported
 * (inside a client definition, say), so each procedure is reported once, keyed
 * by its metadata object identity.
 */
export function collectContractProcedures({
  module,
}: {
  module: LoadedModule;
}): Map<string, ProcedureMeta> {
  const procedures = new Map<string, ProcedureMeta>();
  const seen = new Set<ProcedureMeta>();
  for (const [exportName, exported] of Object.entries(module)) {
    const found = new Map<string, ProcedureMeta>();
    collectProcedures({ value: exported, prefix: "", into: found });
    for (const [key, meta] of found) {
      if (key === "" || seen.has(meta)) continue;
      seen.add(meta);
      procedures.set(`${exportName}.${key}`, meta);
    }
  }
  return procedures;
}

/** Whether a procedure's `ai` exposure is required (it is reachable by users). */
export function isAiExposable({ meta }: { meta: ProcedureMeta }): boolean {
  return (
    meta.userType === "public" ||
    meta.userType === "authenticated" ||
    meta.userType === "user"
  );
}

/** A contract module export is a plain object whose values are procs. */
function contractProcs(value: unknown): unknown[] {
  if (!isRecord(value) || Array.isArray(value)) return [];
  const procs = Object.values(value);
  return procs.some((p) => procedureMeta({ procedure: p })) ? procs : [];
}

/** Minimal shape of a proc's `instanceAccess` metadata this derivation reads. */
interface InstanceAccessShape {
  by: string;
  /** `parent` / `parentRecord`: the parent resource type. */
  type?: string;
}

/**
 * The set of TEAM-SCOPABLE resource types the given contract modules declare.
 *
 * Derived with the SAME `qualifyResourceType({ pluginId, resource })` the RPC
 * middleware uses to key grants, so a type is "team-scopable" here iff the
 * middleware writes grants for it. `by: "global"` is excluded (the deliberate
 * "not team-scoped" marker); a `parent` / `parentRecord` mode names its parent
 * type.
 */
export function deriveTeamScopableTypes({
  modules,
}: {
  modules: readonly LoadedModule[];
}): Set<string> {
  const types = new Set<string>();
  for (const module of modules) {
    for (const exported of Object.values(module)) {
      for (const proc of contractProcs(exported)) {
        const orpc = isRecord(proc) ? proc["~orpc"] : undefined;
        const meta = isRecord(orpc) && isRecord(orpc.meta) ? orpc.meta : {};
        const instanceAccess = isRecord(meta.instanceAccess)
          ? (meta.instanceAccess as unknown as InstanceAccessShape)
          : undefined;
        if (!instanceAccess || instanceAccess.by === "global") continue;
        if (
          (instanceAccess.by === "parent" ||
            instanceAccess.by === "parentRecord") &&
          instanceAccess.type
        ) {
          types.add(instanceAccess.type);
          continue;
        }
        // id / listFilter / record / create / bulk / type: the OWN type of each rule.
        const access = Array.isArray(meta.access)
          ? (meta.access as AccessRule[])
          : [];
        for (const rule of access) {
          types.add(qualifyResourceType({ pluginId: rule.pluginId, resource: rule.resource }));
        }
      }
    }
  }
  return types;
}
