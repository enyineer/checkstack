import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import type { AnyContractProcedure } from "@orpc/contract";
import type { ConfigRegistryValidator } from "../core/backend-api/src/config-registry-validator.ts";
import { defineConfigRegistry } from "../core/common/src/field.ts";
import { toJsonSchema } from "../core/common/src/schema-utils.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import {
  buildProjectedTool,
  collectContractExposures,
  type ProjectedToolSpec,
} from "../core/ai-backend/src/projection.ts";
import {
  collectRegistryConfigFields,
  type RegistryConfigField,
} from "../core/ai-backend/src/registry-config-validation.ts";
import { ToolValidationError } from "../core/ai-backend/src/propose-apply/validation-error.ts";

/**
 * Guard 6 (critic-3 section 5): every contract field marked `registryConfig`
 * (an opaque plugin config: integration connections, notification and auth
 * strategies, telemetry sources) is
 *
 * 1. covered by a `ConfigRegistryValidator` some backend contributes through
 *    `configRegistryValidatorExtensionPoint`, and
 * 2. validated by the generated dry run of its procedure: with a fixture part
 *    schema, one invalid config per marked procedure must come back as a
 *    `ToolValidationError` naming EVERY issue under the config path.
 */

const ROOT = join(import.meta.dir, "..");
const CONTRACT_GLOBS = ["core/*-common/src/rpc-contract.ts", "plugins/*-common/src/rpc-contract.ts"];
const FIXTURE_PART = "fixture.part";

interface MarkedProcedure {
  spec: ProjectedToolSpec;
  fields: RegistryConfigField[];
}

let marked: MarkedProcedure[] = [];
const validatorRegistries = new Set<string>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function loadContracts(): Promise<Map<string, unknown>> {
  const contracts = new Map<string, unknown>();
  for (const pattern of CONTRACT_GLOBS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      const mod = (await import(join(ROOT, file))) as Record<string, unknown>;
      const metadata = (await import(
        join(ROOT, file.replace("rpc-contract.ts", "plugin-metadata.ts"))
      ).catch(() => ({}))) as { pluginMetadata?: { pluginId?: string } };
      const pluginId =
        metadata.pluginMetadata?.pluginId ?? /\/([^/]+)-common\//.exec(file)?.[1] ?? file;
      const procedures: Record<string, unknown> = {};
      for (const exported of Object.values(mod)) {
        if (!isRecord(exported)) continue;
        for (const [key, value] of Object.entries(exported)) {
          if (isRecord(value) && isRecord(value["~orpc"]) && !(key in procedures)) {
            procedures[key] = value;
          }
        }
      }
      if (Object.keys(procedures).length > 0) contracts.set(pluginId, procedures);
    }
  }
  return contracts;
}

interface JsonNode {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  minLength?: number;
  minItems?: number;
  format?: string;
  properties?: Record<string, JsonNode>;
  required?: string[];
  items?: JsonNode;
  anyOf?: JsonNode[];
  oneOf?: JsonNode[];
}

/** The smallest value a JSON schema accepts, for the fields around the config. */
function minimalValue(node: JsonNode): unknown {
  if (node.const !== undefined) return node.const;
  if (node.enum && node.enum.length > 0) return node.enum[0];
  if (node.default !== undefined) return node.default;
  const variants = node.anyOf ?? node.oneOf;
  if (variants && variants.length > 0) return minimalValue(variants[0]);
  const type = Array.isArray(node.type) ? node.type[0] : node.type;
  switch (type) {
    case "string": {
      if (node.format === "uuid") return "00000000-0000-4000-8000-000000000000";
      if (node.format === "uri" || node.format === "url") return "https://example.com";
      if (node.format === "email") return "a@example.com";
      if (node.format === "date-time") return "2026-01-01T00:00:00Z";
      return "a".repeat(Math.max(node.minLength ?? 1, 1));
    }
    case "number":
    case "integer": {
      return node.minimum ?? 1;
    }
    case "boolean": {
      return true;
    }
    case "array": {
      return node.items && (node.minItems ?? 0) > 0 ? [minimalValue(node.items)] : [];
    }
    default: {
      const out: Record<string, unknown> = {};
      for (const key of node.required ?? []) {
        const child = node.properties?.[key];
        if (child) out[key] = minimalValue(child);
      }
      return out;
    }
  }
}

function setPath(root: Record<string, unknown>, path: readonly string[], value: unknown): void {
  let current = root;
  for (const segment of path.slice(0, -1)) {
    if (!isRecord(current[segment])) current[segment] = {};
    current = current[segment] as Record<string, unknown>;
  }
  current[path.at(-1) ?? ""] = value;
}

beforeAll(async () => {
  const contracts = await loadContracts();
  const { projections } = collectContractExposures({ contracts });
  marked = projections
    .filter((spec) => spec.exposure.effect !== "read")
    .map((spec) => ({
      spec,
      fields: collectRegistryConfigFields({
        schema: (spec.procedure as unknown as { "~orpc": { inputSchema?: z.ZodType } })["~orpc"]
          .inputSchema,
      }),
    }))
    .filter(({ fields }) => fields.length > 0);

  const captured = await captureRegistrations({ root: ROOT });
  for (const { arg } of captured.calls) {
    if (isRecord(arg) && "schemaOf" in arg && isRecord(arg.registry)) {
      validatorRegistries.add(String(arg.registry.id));
    }
  }
}, 120_000);

describe("registryConfig markers", () => {
  test("the platform registries are marked on their mutate tools", () => {
    const registries = new Set(
      marked.flatMap(({ fields }) => fields.map(({ hint }) => hint.registry)),
    );
    expect([...registries].toSorted()).toEqual([
      "auth.strategies",
      "gitops.providerType",
      "integration.providers",
      "notification.strategies",
      "secrets.backends",
      "telemetry.source-types",
    ]);
  });

  test("every marked registry has a contributed validator", () => {
    const missing = marked
      .flatMap(({ spec, fields }) =>
        fields.map(({ hint }) => ({ at: `${spec.pluginId}.${spec.procedureKey}`, registry: hint.registry })),
      )
      .filter(({ registry }) => !validatorRegistries.has(registry))
      .map(({ at, registry }) => `${at}: no backend registers a validator for "${registry}"`);
    expect(missing).toEqual([]);
  });

  test("the generated dry run reports every issue of an invalid config", async () => {
    const problems: string[] = [];
    for (const { spec, fields } of marked) {
      const registryIds = new Set(fields.map(({ hint }) => hint.registry));
      const validators = new Map<string, ConfigRegistryValidator>(
        [...registryIds].map((id) => [
          id,
          {
            registry: defineConfigRegistry({ id, label: "Fixture part" }),
            schemaOf: ({ typeId }) =>
              typeId === FIXTURE_PART
                ? z.object({ url: z.string(), retries: z.number().int() })
                : undefined,
            typeIds: () => [FIXTURE_PART],
            typeOfObject: async () => FIXTURE_PART,
          },
        ]),
      );
      const tool = buildProjectedTool({
        procedure: spec.procedure as AnyContractProcedure,
        pluginId: spec.pluginId,
        procedureKey: spec.procedureKey,
        exposure: spec.exposure,
        registryValidators: { get: (id) => validators.get(id) },
      });
      const inputSchema = (spec.procedure as unknown as { "~orpc": { inputSchema: z.ZodType } })[
        "~orpc"
      ].inputSchema;
      const input = minimalValue(toJsonSchema(inputSchema, { io: "input" }) as JsonNode) as Record<
        string,
        unknown
      >;
      for (const { path, hint } of fields) {
        if (hint.typeField) setPath(input, hint.typeField.split("."), FIXTURE_PART);
        // One wrong type and one unknown field (and, unless patching, a missing one).
        setPath(input, path, { url: 5, colour: "red" });
      }
      const at = `${spec.pluginId}.${spec.procedureKey}`;
      const error = await Promise.resolve()
        .then(() =>
          tool.dryRun?.({
            input,
            principal: { type: "user", id: "u1", accessRules: [] },
            rpcClient: { forPlugin: () => ({}) } as never,
          }),
        )
        .then(
          () => undefined,
          (caught: unknown) => caught,
        );
      if (!(error instanceof ToolValidationError)) {
        problems.push(`${at}: the dry run accepted an invalid config`);
        continue;
      }
      for (const { path, hint } of fields) {
        const prefix = path.join(".");
        const reported = new Set(
          error.issues
            .map((issue) => issue.path.join("."))
            .filter((issuePath) => issuePath.startsWith(`${prefix}.`)),
        );
        const expected = [`${prefix}.url`, `${prefix}.colour`];
        if (hint.mode !== "patch") expected.push(`${prefix}.retries`);
        const missing = expected.filter((issuePath) => !reported.has(issuePath));
        if (missing.length > 0) {
          problems.push(
            `${at}: the dry run did not report ${missing.join(", ")} (got: ${error.issues
              .map((issue) => `${issue.path.join(".")} ${issue.message}`)
              .join(" | ")})`,
          );
        }
      }
    }
    expect(marked.length).toBeGreaterThanOrEqual(6);
    expect(problems).toEqual([]);
  });
});
