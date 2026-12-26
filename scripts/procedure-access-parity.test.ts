import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import {
  decideProcedureAccess,
  planProcedureAccess,
  type ProcedureWithMeta,
} from "../core/common/src/index";
import { procedureNeedsSignIn } from "../core/common/src/procedure-gate";
import {
  adminPersona,
  createPersonaAccessApi,
  guestPersona,
  teamPersona,
  userPersona,
  type Persona,
} from "../core/test-utils-frontend/src/persona";

/**
 * Every contract procedure x every kind of caller, through the ONE procedure
 * evaluator both the real access API (auth-frontend) and the test persona API
 * run. Guards the class of bug where a persona admitted a guest the real app
 * crashed on (a ruleless procedure made the real gate THROW): the evaluator
 * must answer every procedure for every caller, refuse a guest every
 * signed-in-only procedure, and admit an admin to everything a browser calls.
 */

const ROOT = join(import.meta.dir, "..");

interface ClientDefinitionLike {
  pluginId: string;
  contract: Record<string, unknown>;
}

function isClientDefinition(value: unknown): value is ClientDefinitionLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "pluginId" in value &&
    typeof value.pluginId === "string" &&
    "contract" in value &&
    typeof value.contract === "object" &&
    value.contract !== null
  );
}

function isProcedure(value: unknown): value is ProcedureWithMeta {
  return typeof value === "object" && value !== null && "~orpc" in value;
}

async function browserProcedures(): Promise<{ id: string; procedure: ProcedureWithMeta }[]> {
  const found = new Map<string, ProcedureWithMeta>();
  for (const pattern of ["core/*-common/src/index.ts", "plugins/*-common/src/index.ts"]) {
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      if (!readFileSync(join(ROOT, file), "utf8").length) continue;
      const module: Record<string, unknown> = await import(join(ROOT, file));
      for (const value of Object.values(module)) {
        if (!isClientDefinition(value)) continue;
        for (const [name, procedure] of Object.entries(value.contract)) {
          if (!isProcedure(procedure)) continue;
          // Service procedures are backend-to-backend; a browser never calls them.
          if (procedure["~orpc"].meta.userType === "service") continue;
          found.set(`${value.pluginId}.${name}`, procedure);
        }
      }
    }
  }
  return [...found].map(([id, procedure]) => ({ id, procedure }));
}

const procedures = await browserProcedures();

const personas: Persona[] = [
  adminPersona(),
  userPersona(),
  guestPersona(),
  teamPersona({
    manageableTypes: ["catalog.system"],
    accessibleIds: { "catalog.system": ["s1"] },
  }),
];

describe("procedure access parity", () => {
  test("finds the contracts", () => {
    expect(procedures.length).toBeGreaterThan(200);
  });

  test("every procedure gets a verdict for every caller, with and without an instance id", () => {
    const failures: string[] = [];
    for (const persona of personas) {
      const api = createPersonaAccessApi({ persona });
      for (const { id, procedure } of procedures) {
        for (const input of [undefined, {}, { id: "s1", systemId: "s1" }]) {
          try {
            const verdict = api.useProcedureAccess(procedure, input);
            if (
              persona.name === "guest" &&
              procedureNeedsSignIn({ procedure }) &&
              verdict.allowed
            ) {
              failures.push(`${id}: a guest is admitted to a signed-in-only procedure`);
            }
            if (persona.name === "admin" && !verdict.allowed) {
              failures.push(`${id}: the admin is refused`);
            }
          } catch (error) {
            failures.push(`${id} (${persona.name}): ${String(error)}`);
          }
        }
      }
    }
    expect([...new Set(failures)]).toEqual([]);
  });

  test("the real API's plan never throws and a guest never fetches team facts", () => {
    const failures: string[] = [];
    for (const { id, procedure } of procedures) {
      for (const isAuthenticated of [true, false]) {
        try {
          const plan = planProcedureAccess({
            procedure,
            input: { id: "s1" },
            accessRules: [],
            rulesLoading: false,
            isAuthenticated,
          });
          if (!isAuthenticated && Object.keys(plan.fetch).length > 0) {
            failures.push(`${id}: a guest would fetch team facts`);
          }
          decideProcedureAccess({
            plan,
            facts: { rulesLoading: false, isAuthenticated },
          });
        } catch (error) {
          failures.push(`${id}: ${String(error)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
