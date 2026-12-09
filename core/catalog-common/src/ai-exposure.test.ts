import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type AiProcedureExposure,
  type ProcedureMetadata,
} from "@checkstack/common";
import { catalogContract } from "./rpc-contract";

const PLUGIN_ID = "catalog";

/** Hand-authored tools in catalog-backend/src/ai that cover write procedures. */
const HAND_AUTHORED_TOOLS = new Set([
  "catalog.createSystem",
  "catalog.updateSystem",
  "catalog.deleteSystem",
  "catalog.createGroup",
  "catalog.updateGroup",
  "catalog.deleteGroup",
  "catalog.addSystemToGroup",
  "catalog.removeSystemFromGroup",
  "catalog.createEnvironment",
  "catalog.setSystemEnvironments",
]);

const procedures = catalogContract as unknown as Record<
  string,
  { "~orpc": { meta: ProcedureMetadata } }
>;

function metaOf(key: string): ProcedureMetadata {
  return procedures[key]["~orpc"].meta;
}

function exposed(key: string) {
  const ai = metaOf(key).ai;
  if (!ai || !("effect" in ai)) throw new Error(`${key} is not exposed`);
  return ai;
}

describe("catalog-common AI exposure", () => {
  it("every user-facing procedure declares ai", () => {
    const missing = Object.keys(procedures).filter((key) => {
      const meta = metaOf(key);
      return isAiExposureRequired({ userType: meta.userType }) && !meta.ai;
    });
    expect(missing).toEqual([]);
  });

  it("keeps the established tool names and core flags", () => {
    expect(exposed("listSystems").name).toBe("catalog.listSystems");
    expect(exposed("listSystems").core).toBe(true);
    expect(exposed("listGroups").name).toBe("catalog.listGroups");
    expect(exposed("listEnvironments").name).toBe("catalog.listEnvironments");
    expect(Boolean(exposed("listGroups").core)).toBe(false);
  });

  it("derives effects from what the procedure does", () => {
    expect(exposed("getSystem").effect).toBe("read");
    expect(exposed("listSystemLinks").effect).toBe("read");
    expect(exposed("addSystemLink").effect).toBe("mutate");
    expect(exposed("updateEnvironment").effect).toBe("mutate");
    expect(exposed("setDefaultEnvironment").effect).toBe("mutate");
    expect(exposed("removeSystemLink").effect).toBe("destructive");
    expect(exposed("removeSystemContact").effect).toBe("destructive");
    expect(exposed("deleteEnvironment").effect).toBe("destructive");
  });

  it("every coveredBy target is a known hand-authored tool", () => {
    const covered = Object.keys(procedures)
      .map((key) => metaOf(key).ai)
      .filter(
        (ai): ai is Extract<AiProcedureExposure, { coveredBy: string }> =>
          Boolean(ai) && "coveredBy" in (ai as object),
      )
      .map((ai) => ai.coveredBy);
    expect(covered.length).toBe(HAND_AUTHORED_TOOLS.size);
    for (const target of covered) {
      expect(HAND_AUTHORED_TOOLS.has(target)).toBe(true);
    }
  });

  it("descriptions are calm prose with resolvable same-plugin placeholders", () => {
    const known = new Set<string>(HAND_AUTHORED_TOOLS);
    for (const key of Object.keys(procedures)) {
      const ai = metaOf(key).ai;
      if (ai && "effect" in ai) known.add(ai.name ?? `${PLUGIN_ID}.${key}`);
    }
    for (const key of Object.keys(procedures)) {
      const ai = metaOf(key).ai;
      if (!ai || !("effect" in ai)) continue;
      expect(ai.description.trim().length).toBeGreaterThan(0);
      expect(ai.description).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({ text: ai.description })) {
        if (ref.startsWith(`${PLUGIN_ID}.`)) {
          expect(
            known.has(ref) || ref.slice(PLUGIN_ID.length + 1) in procedures,
          ).toBe(true);
        }
      }
    }
  });

  it("list reads accept an optional query and limit and stay callable with no input", () => {
    for (const key of ["listSystems", "listGroups", "listEnvironments"]) {
      const schema = (
        procedures[key]["~orpc"] as unknown as {
          inputSchema: {
            safeParse: (v: unknown) => { success: boolean };
          };
        }
      ).inputSchema;
      expect(schema.safeParse(undefined).success).toBe(true);
      expect(schema.safeParse({}).success).toBe(true);
      expect(schema.safeParse({ query: "pay", limit: 5 }).success).toBe(true);
      expect(schema.safeParse({ limit: 0 }).success).toBe(false);
    }
  });
});
