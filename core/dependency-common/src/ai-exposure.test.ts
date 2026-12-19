import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type ProcedureMetadata,
} from "@checkstack/common";
import { dependencyContract } from "./rpc-contract";

const PLUGIN_ID = "dependency";

const procedures = dependencyContract as unknown as Record<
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

describe("dependency-common AI exposure", () => {
  it("every user-facing procedure declares ai", () => {
    const missing = Object.keys(procedures).filter((key) => {
      const meta = metaOf(key);
      return isAiExposureRequired({ userType: meta.userType }) && !meta.ai;
    });
    expect(missing).toEqual([]);
  });

  it("descriptions are calm prose with resolvable same-plugin placeholders", () => {
    const known = new Set<string>();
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

  it("keeps the established tool name", () => {
    expect(exposed("listDependencies").name).toBe("dependency.list");
  });

  it("exposes create/update as mutate and delete as destructive", () => {
    expect(exposed("listSystemDependencies").effect).toBe("read");
    expect(exposed("createDependency").effect).toBe("mutate");
    expect(exposed("updateDependency").effect).toBe("mutate");
    expect(exposed("deleteDependency").effect).toBe("destructive");
  });

  it("excludes only the per-user canvas layout, with a specific reason", () => {
    for (const key of ["getNodePositions", "saveNodePositions"]) {
      const ai = metaOf(key).ai;
      expect(ai && "exclude" in ai ? ai.exclude : "").toContain("canvas layout");
    }
    const excluded = Object.keys(procedures).filter((key) => {
      const ai = metaOf(key).ai;
      return ai && "exclude" in ai;
    });
    expect(excluded.sort()).toEqual(["getNodePositions", "saveNodePositions"]);
  });
});
