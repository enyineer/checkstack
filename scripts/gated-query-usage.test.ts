import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
// Root scripts import workspace code via relative SOURCE paths.
import { resolveProcedureGate, type ProcedureWithMeta } from "../core/common/src/index.ts";
import {
  findPlainGlobalQueries,
  type GlobalQueryProcedure,
  type Offender,
} from "./gated-query-usage.logic";

/**
 * Guard: a frontend never reads a global-only procedure with a plain
 * `useQuery` and no `enabled`. A caller without the global rule (every
 * team-scoped user) gets a guaranteed 403 from it. Use `useGatedQuery`, which
 * derives the gate from the same contract and never fires a denied call.
 * See `gated-query-usage.logic.ts`.
 */

const ROOT = join(import.meta.dir, "..");
const CONTRACTS = ["core/*-common/src/rpc-contract.ts", "plugins/*-common/src/rpc-contract.ts"];
const FRONTENDS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  "core/ui/src/**/*.{ts,tsx}",
];

function isClientDefinition(value: unknown): value is {
  pluginId: string;
  contract: Record<string, unknown>;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    "pluginId" in value &&
    "contract" in value &&
    typeof (value as { contract: unknown }).contract === "object"
  );
}

function isProcedure(value: unknown): value is ProcedureWithMeta {
  return typeof value === "object" && value !== null && "~orpc" in value;
}

async function globalQueryProcedures(): Promise<GlobalQueryProcedure[]> {
  const found: GlobalQueryProcedure[] = [];
  for (const pattern of CONTRACTS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      const mod = (await import(join(ROOT, file))) as Record<string, unknown>;
      for (const [api, value] of Object.entries(mod)) {
        if (!isClientDefinition(value)) continue;
        for (const [procedure, proc] of Object.entries(value.contract)) {
          if (!isProcedure(proc)) continue;
          const meta = proc["~orpc"].meta;
          if (meta.userType === "service" || (meta.access ?? []).length === 0) continue;
          if (resolveProcedureGate({ procedure: proc }).kind !== "global") continue;
          found.push({ api, procedure });
        }
      }
    }
  }
  return found;
}

describe("global-only reads in the frontend", () => {
  test("are gated (useGatedQuery or enabled), never a guaranteed 403", async () => {
    const procedures = await globalQueryProcedures();
    expect(procedures.length).toBeGreaterThan(0);
    const offenders: Offender[] = [];
    for (const pattern of FRONTENDS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        if (!source.includes("useQuery(")) continue;
        offenders.push(...findPlainGlobalQueries({ file, source, procedures }));
      }
    }
    expect(
      offenders.map((o) => `${o.file}:${o.line} ${o.api}.${o.procedure}.useQuery`),
    ).toEqual([]);
  });
});

describe("findPlainGlobalQueries", () => {
  const procedures = [{ api: "AnomalyApi", procedure: "getAnomalies" }];

  test("flags a plain useQuery on a global-only procedure", () => {
    const source = `const client = usePluginClient(AnomalyApi);
const q = client.getAnomalies.useQuery({ state: "anomaly" }, { staleTime: 30_000 });`;
    expect(findPlainGlobalQueries({ file: "x.tsx", source, procedures })).toEqual([
      { file: "x.tsx", line: 2, api: "AnomalyApi", procedure: "getAnomalies" },
    ]);
  });

  test("accepts useGatedQuery and a caller's own enabled", () => {
    const source = `const client = usePluginClient(AnomalyApi);
client.getAnomalies.useGatedQuery({});
client.getAnomalies.useQuery({}, { enabled: allowed });`;
    expect(findPlainGlobalQueries({ file: "x.tsx", source, procedures })).toEqual([]);
  });

  test("ignores the same procedure name on another plugin's client", () => {
    const source = `const other = usePluginClient(OtherApi);
other.getAnomalies.useQuery({});`;
    expect(findPlainGlobalQueries({ file: "x.tsx", source, procedures })).toEqual([]);
  });
});
