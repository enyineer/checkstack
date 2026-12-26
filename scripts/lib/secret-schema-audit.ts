#!/usr/bin/env bun
import path from "node:path";
import { readFileSync } from "node:fs";
import { Glob } from "bun";
import { z } from "zod";
import {
  isSecretSchema,
  schemaAlternatives,
  secretSchemaPaths,
  secretsOptionalSchema,
  toJsonSchema,
} from "../../core/common/src/index.ts";
import { configRegistry } from "../../core/common/src/zod-config.ts";
import { redactSchema, schemaHasSecret } from "../../core/common/src/secret-schema.ts";

/**
 * The behavior every stored config schema with a `secret()` must have, checked
 * on the REAL schemas of the repository (see `stored-secret-schemas.test.ts`).
 * Runs in its own process: it has to see every `secret()` being created.
 */

Error.stackTraceLimit = 50;

const ROOT = path.join(import.meta.dir, "..", "..");
const CANARY = "canary-secret-";

/** Every `secret()` created while the plugins load, before `.max()` and friends copy it. */
const created = new Map<z.ZodType, string>();
const originalAdd = configRegistry.add.bind(configRegistry);
configRegistry.add = ((schema: z.ZodType, meta: Record<string, unknown>) => {
  if (meta["x-secret"] === true && !created.has(schema)) {
    created.set(schema, new Error("created").stack ?? "");
  }
  return originalAdd(schema, meta as never);
}) as typeof configRegistry.add;

const isSchema = (value: unknown): value is z.ZodType =>
  value instanceof z.ZodType;

/** Every zod schema an exported or registered value carries, by where it was found. */
function collectSchemas({
  root,
  label,
  into,
}: {
  root: unknown;
  label: string;
  into: Map<z.ZodType, string>;
}): void {
  const seen = new Set<unknown>();
  const visit = (value: unknown, at: string, depth: number): void => {
    if (typeof value !== "object" || value === null) return;
    if (seen.has(value) || depth > 5) return;
    seen.add(value);
    if (isSchema(value)) {
      if (!into.has(value)) into.set(value, at);
      return;
    }
    let entries: Array<[string, unknown]>;
    try {
      entries = Object.entries(value);
      if (entries.length > 500) return;
    } catch {
      return;
    }
    for (const [key, child] of entries) visit(child, `${at}.${key}`, depth + 1);
  };
  visit(root, label, 0);
}

/** The original `secret()` a derived schema (`.max()`, `.describe()`) was copied from. */
function originsOf(schema: z.ZodType): z.ZodType[] {
  const chain: z.ZodType[] = [];
  let current: z.ZodType | undefined = schema;
  while (current) {
    chain.push(current);
    current = (current._zod as { parent?: z.ZodType }).parent;
  }
  return chain;
}

/** Every secret leaf a schema reaches, to know which `secret()` calls are covered. */
function secretLeaves(schema: z.ZodType): z.ZodType[] {
  const leaves: z.ZodType[] = [];
  const seen = new Set<unknown>();
  const visit = (node: unknown): void => {
    if (typeof node !== "object" || node === null || seen.has(node)) return;
    seen.add(node);
    if (isSchema(node)) {
      for (const alternative of schemaAlternatives(node)) {
        if (isSecretSchema(alternative)) {
          // A wrapper may carry the mark for the secret inside it.
          for (let at: z.ZodType | undefined = alternative; at; ) {
            leaves.push(...originsOf(at));
            const def = at.def as { innerType?: z.ZodType; in?: z.ZodType; out?: z.ZodType };
            at = def.innerType ?? def.in ?? undefined;
          }
          continue;
        }
        for (const child of Object.values(alternative.def)) visit(child);
      }
      return;
    }
    for (const child of Object.values(node)) visit(child);
  };
  visit(schema);
  return leaves;
}

/**
 * Values that fill EVERY secret of a schema, one per combination of union
 * branches a secret sits in. Only the shape matters: the walks must not depend
 * on a value being valid.
 */
export function valuesWithEverySecret(schema: z.ZodType): unknown[] {
  let count = 0;
  const build = (node: z.ZodType, depth: number): unknown[] => {
    if (depth > 8) return [undefined];
    const values: unknown[] = [];
    const alternatives = schemaAlternatives(node);
    const bearing = alternatives.filter((option) => schemaHasSecret(option));
    for (const option of bearing.length > 0 ? bearing : alternatives.slice(0, 1)) {
      if (isSecretSchema(option)) {
        values.push(`${CANARY}${count++}`);
      } else if (option instanceof z.ZodObject) {
        let objects: Array<Record<string, unknown>> = [{}];
        for (const [key, child] of Object.entries(option.shape as Record<string, z.ZodType>)) {
          const options = build(child, depth + 1);
          objects = objects.flatMap((base) =>
            options.map((value) => ({ ...base, [key]: value })),
          );
        }
        values.push(...objects);
      } else if (option instanceof z.ZodArray) {
        const element = option.element as z.ZodType;
        for (const item of build(element, depth + 1)) values.push([item, ...build(element, depth + 1).slice(0, 1)]);
      } else if (option instanceof z.ZodRecord) {
        for (const item of build(option.def.valueType as z.ZodType, depth + 1)) values.push({ key: item });
      } else if (option instanceof z.ZodTuple) {
        values.push((option.def.items as z.ZodType[]).map((item) => build(item, depth + 1)[0]));
      } else if (option instanceof z.ZodLiteral) {
        values.push([...option.values][0]);
      } else if (option instanceof z.ZodEnum) {
        values.push(option.options[0]);
      } else if (option instanceof z.ZodString) {
        values.push("text");
      } else if (option instanceof z.ZodNumber) {
        values.push(1);
      } else if (option instanceof z.ZodBoolean) {
        values.push(false);
      } else {
        values.push(undefined);
      }
    }
    return values.length > 0 ? values : [undefined];
  };
  return build(schema, 0);
}

export interface SecretAuditResult {
  /** Schemas with a secret that were checked, by where they were found. */
  checked: string[];
  /** Those with a secret below the top level. */
  nested: string[];
  problems: string[];
}

export async function auditSecretSchemas(): Promise<SecretAuditResult> {
  process.env.ENCRYPTION_MASTER_KEY ??= "0123456789abcdef".repeat(4);
  // Imported after the registry is patched, so every `secret()` is seen.
  const { captureRegistrations } = await import(
    "../../core/scripts/src/doctor/capture-registrations.ts"
  );
  const { mergeConfigSecrets, redactConfigSecrets, storedSecretFieldsOf } = await import(
    "../../core/backend-api/src/config-secrets.ts"
  );
  const { decryptConfigSecrets, encryptConfigSecrets } = await import(
    "../../core/backend-api/src/host.ts"
  );

  const schemas = new Map<z.ZodType, string>();
  const captured = await captureRegistrations({ root: ROOT, afterPluginsReady: true });
  for (const { pluginId, method, arg } of captured.calls) {
    collectSchemas({ root: arg, label: `${pluginId}:${method}`, into: schemas });
  }
  for (const { pluginId, id, definition } of captured.definitions) {
    collectSchemas({ root: definition, label: `${pluginId}.${id}`, into: schemas });
  }
  // Settings and stores that no registration call carries: the exports of
  // every backend and common module that declares a secret.
  for (const pattern of ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"]) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      if (/\.(test|it\.test|stories)\.ts$|\/generated\//.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      if (!/\bsecret\(|\.secret\(/.test(source)) continue;
      collectSchemas({
        root: { ...((await import(path.join(ROOT, file))) as object) },
        label: file,
        into: schemas,
      });
    }
  }

  const checked: string[] = [];
  const nested: string[] = [];
  const problems: string[] = [];
  const covered = new Set<z.ZodType>();

  for (const [schema, label] of schemas) {
    if (!schemaHasSecret(schema)) continue;
    for (const leaf of secretLeaves(schema)) covered.add(leaf);
    const isConfig = schemaAlternatives(schema).every(
      (option) => option instanceof z.ZodObject,
    );
    if (!isConfig) continue;
    checked.push(label);
    const paths = secretSchemaPaths(schema);
    if (paths.some((at) => at.length > 1)) nested.push(label);

    // A form learns which fields are secret from the JSON Schema alone.
    const marks = JSON.stringify(toJsonSchema(schema)).match(/"x-secret":true/g) ?? [];
    if (marks.length < paths.length) {
      problems.push(`${label}: its JSON Schema marks ${marks.length} of ${paths.length} secrets, so a form shows the rest as plain text`);
    }

    const report = (data: unknown, what: string) =>
      problems.push(`${label}: ${what} (${JSON.stringify(data)})`);
    for (const value of valuesWithEverySecret(schema)) {
      const data = structuredClone(value) as Record<string, unknown>;
      if (!JSON.stringify(data).includes(CANARY)) continue;
      const stored = encryptConfigSecrets({ schema, data });
      if (JSON.stringify(stored).includes(CANARY)) report(data, "a secret is stored in the clear");
      const read = decryptConfigSecrets({
        schema,
        data: stored,
        onFailure: ({ error }) => {
          throw error;
        },
      });
      if (JSON.stringify(read) !== JSON.stringify(data)) report(data, "a stored config does not read back unchanged");
      const redacted = redactConfigSecrets({ schema, data: read });
      if (JSON.stringify(redacted).includes(CANARY)) report(data, "a secret survives redaction");
      const parsed = JSON.stringify(redactSchema(schema).safeParse(redacted).data ?? {});
      if (parsed.includes(CANARY)) report(data, "a secret survives the redacted output schema");
      const resaved = mergeConfigSecrets({ schema, incoming: redacted, stored });
      if (JSON.stringify(sorted(resaved)) !== JSON.stringify(sorted(stored))) {
        report(data, "saving the redacted config again loses or changes a stored secret");
      }
      const secrets = JSON.stringify(data).split(CANARY).length - 1;
      if (storedSecretFieldsOf({ schema, data }).length !== secrets) report(data, "a stored secret is not listed as stored");
      if (secretsOptionalSchema(schema).safeParse(redacted).error?.issues.some((issue) => paths.some((at) => at.join(".") === issue.path.join(".")))) {
        report(data, "the update schema refuses a kept secret");
      }
    }
  }

  for (const [schema, stack] of created) {
    if (covered.has(schema)) continue;
    const at = stack
      .split("\n")
      .find((line) => /\/(core|plugins)\//.test(line) && !/core\/common\/src\/(zod-config|field|secret-schema)\.ts|secret-schema-audit/.test(line));
    // A copy the platform derived (`redactSchema`, the update schema) names no
    // declaration outside the schema helpers.
    if (at === undefined) continue;
    problems.push(`a secret() no audited schema contains: export the config schema it belongs to. Created ${at.trim()}`);
  }
  return { checked: checked.toSorted(), nested: nested.toSorted(), problems };
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sorted(item));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, child]) => [key, sorted(child)]),
  );
}

if (import.meta.main) {
  const result = await auditSecretSchemas();
  await Bun.write(Bun.stdout, `\n${JSON.stringify(result)}\n`);
  // Loaded plugins may keep timers running.
  process.exit(0);
}
