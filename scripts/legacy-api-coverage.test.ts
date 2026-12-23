/**
 * An API client written for the last 0.x release keeps working.
 *
 * `fixtures/contracts-0.149.json` holds the input and output shape of every
 * public procedure of the released 0.149.0. This compares them with the current
 * contracts: a procedure that disappeared, an input field that is no longer
 * understood or newly required, or an output field a client may read that is
 * gone must have a translation in its plugin's `src/legacy-api.ts` (see
 * `LegacyApi` in backend-api). Nothing here is hand-listed except the fields a
 * translation deliberately does not bring back, each with its reason.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { contractProcedures, loadApiContracts, procedureDef, toJsonSchema } from "./lib/api-contracts.ts";

const ROOT = path.resolve(import.meta.dir, "..");

interface Shape {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  required?: string[];
  properties?: Record<string, Shape>;
  items?: Shape;
  anyOf?: Shape[];
  oneOf?: Shape[];
  allOf?: Shape[];
  $ref?: string;
  additionalProperties?: unknown;
}

const fixtureSchema = z.record(
  z.string(),
  z.object({
    operationType: z.enum(["query", "mutation"]),
    input: z.unknown(),
    output: z.unknown(),
  }),
);

/**
 * Differences a 0.x client can live with. The value says why.
 */
const HARMLESS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    ["command.search", "command.getCommands"].flatMap((id) =>
      ["requiredAccessRules", "manageCapability"].map((field) => [
        `${id} output [].${field}`,
        "optional, and repeated a check the server already made: a result the caller may not open is never in the list",
      ]),
    ),
  ),
  "notification.getDeliveryStrategies output [].contactResolution.provider":
    "named the OAuth provider of a social contact lookup, which no strategy declares any more",
  "notification.listNotificationTargets output [].legacyGroupIdTemplate":
    "an internal id template of the removed groups",
  "gitops.listSecrets": "secrets.listSecrets returns every field gitops.listSecrets did",
};

function branches(shape: Shape): Shape[] {
  return [shape, ...(shape.anyOf ?? []), ...(shape.oneOf ?? []), ...(shape.allOf ?? [])];
}

/** The property `key` anywhere in the unions of a shape. */
function property(shape: Shape, key: string): Shape | undefined {
  for (const branch of branches(shape)) {
    const found = branch.properties?.[key];
    if (found) return found;
  }
  return undefined;
}

const isObject = (shape: Shape): boolean => branches(shape).some((b) => b.properties !== undefined);
const isList = (shape: Shape): Shape | undefined => branches(shape).find((b) => b.items)?.items;
const typesOf = (shape: Shape): Set<string> =>
  new Set(
    branches(shape).flatMap((b) => (Array.isArray(b.type) ? b.type : b.type ? [b.type] : [])),
  );

/** Input a 0.x client sends that the current schema would not understand. */
function inputProblems({ old, now, at }: { old: Shape; now: Shape; at: string }): string[] {
  const problems: string[] = [];
  const had = typesOf(old);
  const has = typesOf(now);
  const kinds = [...had].filter((type) => type !== "null" && type !== "number");
  if (has.size > 0 && kinds.length > 0 && !kinds.some((type) => has.has(type))) {
    return [`${at} was ${kinds.join("|")}, is ${[...has].join("|")}`];
  }
  if (had.has("number") && has.size > 0 && !has.has("number") && !has.has("integer")) {
    return [`${at} was a number, is ${[...has].join("|")}`];
  }
  if (isObject(old) && isObject(now)) {
    for (const branch of branches(old)) {
      for (const [key, value] of Object.entries(branch.properties ?? {})) {
        const current = property(now, key);
        if (current) problems.push(...inputProblems({ old: value, now: current, at: `${at}.${key}` }));
        // An open record (a plugin-owned config) hands every field on.
        else if (!branches(now).some((b) => b.properties && b.additionalProperties)) {
          problems.push(`${at}.${key} is not understood`);
        }
      }
    }
    for (const key of now.required ?? []) {
      if (!property(old, key)) problems.push(`${at}.${key} is newly required`);
      else if (!(old.required ?? []).includes(key) && !old.anyOf && !old.oneOf) {
        problems.push(`${at}.${key} is newly required`);
      }
    }
  }
  const oldItem = isList(old);
  const item = isList(now);
  if (oldItem && item) problems.push(...inputProblems({ old: oldItem, now: item, at: `${at}[]` }));
  return problems;
}

/** Output a 0.x client reads that the current procedure no longer returns. */
function outputProblems({ old, now, at }: { old: Shape; now: Shape; at: string }): string[] {
  const problems: string[] = [];
  const oldItem = isList(old);
  const item = isList(now);
  if (oldItem && !isObject(old)) {
    return item
      ? outputProblems({ old: oldItem, now: item, at: `${at}[]` })
      : isObject(now)
        ? [`${at} was a list`]
        : [];
  }
  if (!isObject(old)) {
    const had = typesOf(old);
    const has = typesOf(now);
    return had.has("number") && has.has("string") && !has.has("number") ? [`${at} was a number`] : [];
  }
  for (const branch of branches(old)) {
    for (const [key, value] of Object.entries(branch.properties ?? {})) {
      const current = property(now, key);
      if (current) problems.push(...outputProblems({ old: value, now: current, at: `${at}.${key}` }));
      else if (isObject(now)) problems.push(`${at}.${key} is gone`);
    }
  }
  return problems;
}

async function legacyProcedures(): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>([["pluginmanager", new Set(["events"])]]);
  for await (const file of new Bun.Glob("{core,plugins}/*-backend/src/legacy-api.ts").scan(ROOT)) {
    const mod = (await import(path.join(ROOT, file))) as { legacyApi?: Record<string, unknown> };
    const dir = path.basename(path.dirname(path.dirname(file))).replace(/-backend$/, "");
    out.set(dir, new Set(Object.keys(mod.legacyApi ?? {})));
  }
  return out;
}

describe("API clients of the last 0.x release", () => {
  test("every difference to the 0.149.0 contracts is translated", async () => {
    const old = fixtureSchema.parse(
      JSON.parse(readFileSync(path.join(import.meta.dir, "fixtures/contracts-0.149.json"), "utf8")),
    );
    expect(Object.keys(old).length).toBeGreaterThan(400);
    const { contracts, importErrors } = await loadApiContracts();
    expect(importErrors).toEqual([]);
    const current = new Map<string, NonNullable<ReturnType<typeof procedureDef>>>(
      contracts
        .filter((contract) => contract.version === 1)
        .flatMap(({ pluginId, contract }) =>
          [...contractProcedures(contract)].map(([name, def]) => [`${pluginId}.${name}`, def] as const),
        ),
    );
    const translated = await legacyProcedures();

    const uncovered: string[] = [];
    for (const [id, was] of Object.entries(old)) {
      const [pluginId = "", name = ""] = id.split(".");
      if (translated.get(pluginId)?.has(name)) continue;
      const def = current.get(id);
      if (!def) {
        uncovered.push(`${id} was removed`);
        continue;
      }
      const input = toJsonSchema({ schema: def.inputSchema, io: "input" }) as Shape | null;
      const output = toJsonSchema({ schema: def.outputSchema, io: "output" }) as Shape | null;
      const problems = [
        ...(was.input && input ? inputProblems({ old: was.input, now: input, at: "" }).map((p) => `input ${p.replace(/^\./, "")}`) : []),
        ...(was.output && output ? outputProblems({ old: was.output, now: output, at: "" }).map((p) => `output ${p.replace(/^\./, "")}`) : []),
      ];
      uncovered.push(
        ...problems
          .map((problem) => `${id} ${problem}`)
          .filter((line) => !Object.keys(HARMLESS).some((known) => line.startsWith(known))),
      );
    }
    expect(uncovered).toEqual([]);
  });

  test("a translation only exists for a procedure 0.x had", async () => {
    const old = JSON.parse(
      readFileSync(path.join(import.meta.dir, "fixtures/contracts-0.149.json"), "utf8"),
    ) as Record<string, unknown>;
    const invented: string[] = [];
    for (const [pluginId, names] of await legacyProcedures()) {
      expect(existsSync(path.join(ROOT, "core", `${pluginId}-common`))).toBe(true);
      for (const name of names) {
        const id = `${pluginId}.${name}`;
        if (!(id in old)) invented.push(id);
      }
    }
    expect(invented).toEqual([]);
  });
});
