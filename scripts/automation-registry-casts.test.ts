import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard for the compile-time-safe automation registries: actions, triggers,
 * entity triggers and outcomes are declared with `defineAction` /
 * `defineTrigger` / `defineEntityTrigger` / `defineOutcome`, which infer the
 * types from the schemas and erase them at the registry boundary. A cast to a
 * definition type (`as ActionDefinition<unknown, unknown>`, `as unknown as
 * CatalogOutcome`, a string `as EntityKind`, ...) silences exactly the
 * mismatch between a definition's schema and its callbacks that the compiler
 * should report, so none is allowed anywhere under `core/` or `plugins/`,
 * tests included (tests build their fixtures with the same helpers).
 *
 * The one exemption is `core/common/src/branded-ids.ts`, which IS the
 * `entityKind()` brand constructor.
 */
const ROOT = path.join(import.meta.dir, "..");

const EXEMPT = new Set(["core/common/src/branded-ids.ts"]);

const FORBIDDEN: Array<{ pattern: RegExp; fix: string }> = [
  {
    pattern:
      /\bas\s+(?:unknown\s+as\s+)?(?:ActionDefinition|TriggerDefinition|DefinedAction|DefinedActionOf|DefinedTrigger|DefinedTriggerOf|RegisteredAction|RegisteredTrigger)\b/,
    fix: "declare it with defineAction / defineTrigger, which infer the types and erase them for the registry",
  },
  {
    pattern:
      /\bas\s+(?:unknown\s+as\s+)?(?:CatalogOutcome|OutcomeSpec|StateOutcomeSpec|EventOutcomeSpec|DefinedOutcome)\b/,
    fix: "declare it with defineOutcome({ entity, ... }), which types state from the entity",
  },
  {
    pattern:
      /\bas\s+(?:unknown\s+as\s+)?(?:EntityTriggerSpec|AnyEntityTriggerSpec|DefinedEntityTrigger)\b/,
    fix: "declare it with defineEntityTrigger({ entity, toPayload, ... })",
  },
  {
    pattern: /\bas\s+(?:unknown\s+as\s+)?EntityKind\b/,
    fix: "brand the kind with entityKind(\"...\") or use the entity type's `kind`",
  },
  {
    pattern: /\bconfig:\s*\w+(?:\.\w+)*\.config\s+as\s+never\b/,
    fix: "parse the stored trigger config with the trigger's versioned schema (parseTriggerSetupConfig)",
  },
];

function sources(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "generated") continue;
        walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
        files.push(full);
      }
    }
  };
  for (const top of ["core", "plugins"]) {
    for (const pkg of fs.readdirSync(path.join(ROOT, top))) {
      const src = path.join(ROOT, top, pkg, "src");
      if (fs.existsSync(src)) walk(src);
    }
  }
  return files.filter((file) => !EXEMPT.has(path.relative(ROOT, file)));
}

describe("automation registry casts", () => {
  it("no source casts an action, trigger, entity trigger, outcome or entity kind", () => {
    const offenders = sources().flatMap((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, index) =>
          FORBIDDEN.filter(({ pattern }) => pattern.test(line)).map(
            ({ fix }) =>
              `${path.relative(ROOT, file)}:${index + 1}: ${line.trim()} -> ${fix}`,
          ),
        ),
    );
    expect(offenders).toEqual([]);
  });

  it("flags each forbidden shape", () => {
    const samples = [
      "actions.register(createIssue as ActionDefinition<unknown, unknown>, meta);",
      "trigger as unknown as TriggerDefinition<unknown, unknown>,",
      "return outcome as unknown as CatalogOutcome;",
      "outcomes.register(spec as StateOutcomeSpec<HealthState>);",
      "triggers: [closed as AnyEntityTriggerSpec],",
      'entityKind: "health" as EntityKind,',
      "config: t.config as never,",
    ];
    for (const sample of samples) {
      expect(FORBIDDEN.some(({ pattern }) => pattern.test(sample))).toBe(true);
    }
    for (const fine of [
      "const action = defineAction({ id: \"x\" });",
      "entityKind: entityKind(\"health\"),",
      "const config = await parseTriggerSetupConfig({ trigger, rawConfig });",
    ]) {
      expect(FORBIDDEN.some(({ pattern }) => pattern.test(fine))).toBe(false);
    }
  });
});
