import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type ProcedureMetadata,
} from "@checkstack/common";
import { anomalyContract } from "./rpc-contract";

const PLUGIN_ID = "anomaly";

const procedures = anomalyContract as unknown as Record<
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

describe("anomaly-common AI exposure", () => {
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

  it("keeps the established tool name and core flag", () => {
    expect(exposed("getAnomalies").name).toBe("anomaly.list");
    expect(exposed("getAnomalies").core).toBe(true);
  });

  it("exposes suppression, mutes and config", () => {
    expect(exposed("getAnomalyConfig").effect).toBe("read");
    expect(exposed("updateAnomalyConfig").effect).toBe("mutate");
    expect(exposed("updateAnomalyAssignmentConfig").effect).toBe("mutate");
    expect(exposed("suppressAnomaly").effect).toBe("mutate");
    expect(exposed("unsuppressAnomaly").effect).toBe("mutate");
    expect(exposed("muteAnomalyNotification").effect).toBe("mutate");
    expect(exposed("listAnomalyNotificationMutes").effect).toBe("read");
  });

  it("excludes nothing", () => {
    const excluded = Object.keys(procedures).filter((key) => {
      const ai = metaOf(key).ai;
      return ai && "exclude" in ai;
    });
    expect(excluded).toEqual([]);
  });
});
