/**
 * Loads every plugin's API contract (one entry per `(pluginId, version)`)
 * from the `*-common` packages. Shared by the API stability snapshot check and
 * the SDK generator so both see exactly what the running backend serves.
 *
 * A contract is discovered from a `ClientDefinition` export (the `*Api` object
 * built with `createClientDefinition(contract, pluginMetadata)`), which carries
 * the `pluginId`, the `contract` and the declared `version`. A plugin that
 * serves several versions side by side simply exports one definition per
 * version; nothing here is hand-listed, so a new plugin or a new version is
 * picked up automatically.
 */
import { Glob } from "bun";
import { z } from "zod";
import { extractErrorMessage } from "../../core/common/src/error-utils.ts";

const COMMON_GLOBS = [
  "core/*-common/src/index.ts",
  "plugins/*-common/src/index.ts",
];

export interface LoadedApiContract {
  pluginId: string;
  version: number;
  contract: Record<string, unknown>;
  /** The `*-common` source file the definition was found in. */
  file: string;
  /** The export name of the `ClientDefinition`. */
  exportName: string;
}

export interface DeprecationInfo {
  since: string;
  removeIn?: string;
  use?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

interface ClientDefinitionLike {
  pluginId: string;
  version?: number;
  contract: Record<string, unknown>;
}

function isClientDefinition(value: unknown): value is ClientDefinitionLike {
  return (
    isRecord(value) &&
    typeof value.pluginId === "string" &&
    isRecord(value.contract) &&
    // A definition has no procedure-like `~orpc` of its own.
    !("~orpc" in value)
  );
}

/** The oRPC definition (`~orpc`) of a contract procedure, when it is one. */
export function procedureDef(
  value: unknown,
): { meta?: Record<string, unknown>; inputSchema?: unknown; outputSchema?: unknown } | undefined {
  if (!isRecord(value)) return undefined;
  const def = value["~orpc"];
  return isRecord(def) ? def : undefined;
}

/** Flat `name -> procedure` map of a contract (top-level procedures only). */
export function contractProcedures(
  contract: Record<string, unknown>,
): Map<string, NonNullable<ReturnType<typeof procedureDef>>> {
  const out = new Map<string, NonNullable<ReturnType<typeof procedureDef>>>();
  for (const [name, value] of Object.entries(contract)) {
    const def = procedureDef(value);
    if (def) out.set(name, def);
  }
  return out;
}

export async function loadApiContracts(): Promise<{
  contracts: LoadedApiContract[];
  importErrors: string[];
}> {
  const files: string[] = [];
  for (const pattern of COMMON_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  files.sort();

  const contracts: LoadedApiContract[] = [];
  const importErrors: string[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    let mod: Record<string, unknown>;
    try {
      mod = (await import(`../../${file}`)) as Record<string, unknown>;
    } catch (error) {
      importErrors.push(`${file}: ${extractErrorMessage(error).split("\n")[0]}`);
      continue;
    }
    for (const [exportName, exported] of Object.entries(mod)) {
      if (!isClientDefinition(exported)) continue;
      const version = exported.version ?? 1;
      const key = `${exported.pluginId}@${version}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contracts.push({
        pluginId: exported.pluginId,
        version,
        contract: exported.contract,
        file,
        exportName,
      });
    }
  }
  contracts.sort(
    (a, b) => a.pluginId.localeCompare(b.pluginId) || a.version - b.version,
  );
  return { contracts, importErrors };
}

/** JSON Schema of a procedure input/output; `null` when the procedure declares none. */
export function toJsonSchema({
  schema,
  io,
}: {
  schema: unknown;
  io: "input" | "output";
}): unknown {
  if (!(schema instanceof z.ZodType)) return null;
  const json = z.toJSONSchema(schema, {
    io,
    unrepresentable: "any",
    target: "draft-2020-12",
  }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/** Deprecation metadata of a procedure def (`meta.deprecated`), if any. */
export function deprecationOf(
  def: NonNullable<ReturnType<typeof procedureDef>>,
): DeprecationInfo | undefined {
  const deprecated = def.meta?.deprecated;
  if (!isRecord(deprecated) || typeof deprecated.since !== "string") {
    return undefined;
  }
  return {
    since: deprecated.since,
    ...(typeof deprecated.removeIn === "string"
      ? { removeIn: deprecated.removeIn }
      : {}),
    ...(typeof deprecated.use === "string" ? { use: deprecated.use } : {}),
  };
}
