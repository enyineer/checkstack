import { beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";
import { z } from "zod";
// Relative source paths: see scripts/check-ai-exposure.ts.
import { collectContractProcedures } from "../core/scripts/src/doctor/contracts.ts";

/**
 * The effect of a contract procedure decides whether an assistant may run it
 * without a person: `read` always runs, `mutate` runs in auto mode and in
 * unattended runs, `destructive` never does. Nothing else can check that the
 * author chose the right word, so the doubtful cases are listed here with the
 * reason. A new entry is a decision, not a formality:
 *
 * - `read` means no side effect outside the platform, and no address or code the
 *   caller chose.
 * - `destructive` is deleting data, taking access away, acting as somebody else
 *   and installing code.
 *
 * The `read` procedures that are a POST have their own reviewed list in
 * `operation-types.test.ts`.
 */

const ROOT = resolve(import.meta.dir, "..");

/** Tools whose name says "taken away" but that take nothing away for good. */
const HARMLESS_REMOVALS: Record<string, string> = {
  "catalog.removeSystemFromGroup": "only the membership, which can be added again",
  "backstage.rejectEntityLink": "a rejected link can be restored",
};

const REMOVAL_NAME = /^(?:bulk)?(?:delete|remove|revoke|uninstall|install|purge|reject)/i;
const PROBE_NAME = /^(?:test|probe)/;

const MetaSchema = z.object({
  operationType: z.string().optional(),
  ai: z
    .object({
      effect: z.string().optional(),
      destructiveWhen: z
        .custom<(input: unknown) => boolean>((value) => typeof value === "function")
        .optional(),
    })
    .optional(),
});
type Meta = z.infer<typeof MetaSchema>;

let tools: Array<{ name: string; meta: Meta }>;

beforeAll(async () => {
  tools = [];
  for (const pattern of [
    "core/*-common/src/rpc-contract.ts",
    "plugins/*-common/src/rpc-contract.ts",
  ]) {
    for (const file of [...new Glob(pattern).scanSync(ROOT)].toSorted()) {
      const module = (await import(resolve(ROOT, file))) as Record<string, unknown>;
      const plugin = file.split("/")[1].replace(/-common$/, "");
      for (const [key, meta] of collectContractProcedures({ module })) {
        // `key` is the path inside the module; its end is the procedure.
        const name = `${plugin}.${key.split(".").at(-1)}`;
        if (!tools.some((tool) => tool.name === name)) {
          tools.push({ name, meta: MetaSchema.parse(meta) });
        }
      }
    }
  }
});

function effectOf(meta: Meta): string | undefined {
  return meta.ai?.effect;
}

describe("the effects contracts declare for AI tools", () => {
  test("a test or a probe is never a read, even when it stores nothing", () => {
    const found = tools
      .filter(
        ({ name, meta }) =>
          effectOf(meta) === "read" &&
          meta.operationType === "mutation" &&
          PROBE_NAME.test(name.split(".")[1]),
      )
      .map(({ name }) => name);
    expect(found).toEqual([]);
  });

  test("what removes or installs something is destructive", () => {
    const found = tools
      .filter(
        ({ name, meta }) =>
          effectOf(meta) === "mutate" &&
          REMOVAL_NAME.test(name.split(".")[1]) &&
          !(name in HARMLESS_REMOVALS),
      )
      .map(({ name }) => name);
    expect(found).toEqual([]);
  });

  test("what changes how long data is kept is destructive, at least for that input", () => {
    const found = tools
      .filter(({ name, meta }) => {
        if (!/retention/i.test(name) && !/^(?:log|metric|trace)stream\.updateStream$/.test(name)) {
          return false;
        }
        return effectOf(meta) === "mutate" && meta.ai?.destructiveWhen === undefined;
      })
      .map(({ name }) => name);
    expect(found).toEqual([]);
  });

  test("only the harmful input of these tools always needs a person", () => {
    const cases: Array<[name: string, harmful: unknown, harmless: unknown]> = [
      ["storage.selectAdapter", { sizeClass: "large", adapterId: null }, { sizeClass: "large", adapterId: "db" }],
      ["auth.updateApplication", { id: "a", roles: [] }, { id: "a", name: "CI" }],
      ["auth.setCreateGrant", { allowed: false }, { allowed: true }],
      ["auth.writeRelation", { relation: "owner" }, { relation: "editor" }],
      ["auth.setObjectPublic", { isPublic: false }, { isPublic: true }],
      ["automation.testStep", { mode: "execute" }, { mode: "preview" }],
      ["gitops.updateProvider", { config: { deletionPolicy: "auto" } }, { config: { deletionPolicy: "orphan" } }],
      ["logstream.updateStream", { body: { config: { rawRetentionDays: 1 } } }, { body: { name: "x" } }],
      ["metricstream.updateStream", { body: { config: { hourlyRetentionDays: 1 } } }, { body: { name: "x" } }],
      ["tracestream.updateStream", { body: { config: { hotRetentionHours: 24 } } }, { body: { name: "x" } }],
    ];
    for (const [name, harmful, harmless] of cases) {
      const check = tools.find((tool) => tool.name === name)?.meta.ai?.destructiveWhen;
      expect([name, check?.(harmful), check?.(harmless)]).toEqual([name, true, false]);
    }
  });
});
