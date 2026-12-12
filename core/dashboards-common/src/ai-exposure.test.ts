import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type ProcedureMetadata,
} from "@checkstack/common";
import { dashboardsAiTools } from "./ai-tools";
import { dashboardsContract } from "./rpc-contract";

const PLUGIN_ID = "dashboards";
/** Hand-authored tools registered by dashboards-backend. */
const HAND_AUTHORED = [
  "dashboards.propose",
  "dashboards.getBuildingBlocks",
  "dashboards.inspect",
];

const procedures = dashboardsContract as unknown as Record<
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

describe("dashboards-common AI exposure", () => {
  it("every user-facing procedure declares ai", () => {
    const missing = Object.keys(procedures).filter((key) => {
      const meta = metaOf(key);
      return isAiExposureRequired({ userType: meta.userType }) && !meta.ai;
    });
    expect(missing).toEqual([]);
  });

  it("descriptions are calm prose with resolvable same-plugin placeholders", () => {
    const known = new Set<string>(HAND_AUTHORED);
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


  it("exposes management and reads with the right effects", () => {
    expect(exposed("listDashboards").effect).toBe("read");
    expect(exposed("listDashboardsForSystem").effect).toBe("read");
    expect(exposed("getDashboard").effect).toBe("read");
    expect(exposed("deleteDashboard").effect).toBe("destructive");
  });

  it("routes create and update through the validating propose tool", () => {
    expect(metaOf("createDashboard").ai).toEqual({ handTool: dashboardsAiTools.propose });
    expect(metaOf("updateDashboard").ai).toEqual({ handTool: dashboardsAiTools.propose });
    expect(dashboardsAiTools.propose.name).toBe("dashboards.propose");
  });

  it("excludes nothing", () => {
    const excluded = Object.keys(procedures).filter((key) => {
      const ai = metaOf(key).ai;
      return ai && "exclude" in ai;
    });
    expect(excluded).toEqual([]);
  });
});
