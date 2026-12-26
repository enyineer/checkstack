import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type AiProcedureExposure,
  type ProcedureMetadata,
} from "@checkstack/common";
import { catalogContract } from "./rpc-contract";

const PLUGIN_ID = "catalog";

/** Catalog has no hand-authored tools: every write is generated from its procedure's `ai` declaration. */
const HAND_AUTHORED_TOOLS = new Set<string>();

/** The write tools that used to be hand-written; their names are persisted, so they must not drift. */
const GENERATED_WRITE_TOOLS: Record<string, { effect: "mutate" | "destructive"; tool: string }> = {
  createSystem: { effect: "mutate", tool: "catalog.createSystem" },
  updateSystem: { effect: "mutate", tool: "catalog.updateSystem" },
  deleteSystem: { effect: "destructive", tool: "catalog.deleteSystem" },
  createGroup: { effect: "mutate", tool: "catalog.createGroup" },
  updateGroup: { effect: "mutate", tool: "catalog.updateGroup" },
  deleteGroup: { effect: "destructive", tool: "catalog.deleteGroup" },
  addSystemToGroup: { effect: "mutate", tool: "catalog.addSystemToGroup" },
  removeSystemFromGroup: { effect: "mutate", tool: "catalog.removeSystemFromGroup" },
  createEnvironment: { effect: "mutate", tool: "catalog.createEnvironment" },
  setSystemEnvironments: { effect: "mutate", tool: "catalog.setSystemEnvironments" },
};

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
    expect(exposed("listSystems").id).toBe("catalog.listSystems");
    expect(exposed("listSystems").core).toBe(true);
    expect(exposed("listGroups").id).toBe("catalog.listGroups");
    expect(exposed("listEnvironments").id).toBe("catalog.listEnvironments");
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
    expect(exposed("bulkDeleteSystems").effect).toBe("destructive");
    expect(exposed("bulkDeleteGroups").effect).toBe("destructive");
    expect(exposed("bulkDeleteEnvironments").effect).toBe("destructive");
  });

  it("has no hand-tool coverage", () => {
    const covered = Object.keys(procedures)
      .map((key) => metaOf(key).ai)
      .filter((ai) => ai !== undefined && "handTool" in ai);
    expect(covered.length).toBe(HAND_AUTHORED_TOOLS.size);
  });

  it("generates the former hand-written write tools under the same names", () => {
    for (const [key, expected] of Object.entries(GENERATED_WRITE_TOOLS)) {
      const ai = exposed(key);
      expect(ai.effect, key).toBe(expected.effect);
      expect(ai.id ?? `${PLUGIN_ID}.${key}`, key).toBe(expected.tool);
    }
  });

  it("descriptions are calm prose with resolvable same-plugin placeholders", () => {
    const known = new Set<string>(HAND_AUTHORED_TOOLS);
    for (const key of Object.keys(procedures)) {
      const ai = metaOf(key).ai;
      if (ai && "effect" in ai) known.add(ai.id ?? `${PLUGIN_ID}.${key}`);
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
