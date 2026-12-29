/**
 * What a manifest manages is read-only over the API: a file that did not change
 * is not applied again, so a change made elsewhere would stay. Every procedure
 * that changes or removes such an object says so in its contract
 * (`meta.gitops`), and the RPC pipeline refuses the call (see
 * `core/backend-api/src/gitops-lock.test.ts`).
 *
 * The catalog and the health checks have the same proof next to their routers.
 */
import { describe, expect, it } from "bun:test";
import type { GitOpsLockDeclaration } from "../core/common/src";
import { anomalyContract } from "../core/anomaly-common/src";
import { automationContract } from "../core/automation-common/src";
import { dependencyContract } from "../core/dependency-common/src";
import { satelliteContract } from "../core/satellite-common/src";
import { sloContract } from "../core/slo-common/src";
import { z } from "zod";

const LOCKED: Record<string, GitOpsLockDeclaration> = {
  "anomaly.updateAnomalyConfig": { kind: "Healthcheck", idParam: "configurationId" },
  "anomaly.updateAnomalyAssignmentConfig": { kind: "System", idParam: "systemId" },
  "automation.updateAutomation": { kind: "Automation", idParam: "id" },
  "automation.deleteAutomation": { kind: "Automation", idParam: "id" },
  "automation.toggleAutomation": { kind: "Automation", idParam: "id" },
  // An edge belongs to its source system, also in the manifest.
  "dependency.createDependency": { kind: "System", idParam: "sourceSystemId" },
  "dependency.updateDependency": { kind: "System", idParam: "systemId" },
  "dependency.deleteDependency": { kind: "System", idParam: "systemId" },
  "satellite.updateSatellite": { kind: "Satellite", idParam: "id" },
  "satellite.deleteSatellite": { kind: "Satellite", idParam: "id" },
  "slo.updateObjective": { kind: "SLO", idParam: "id" },
  "slo.deleteObjective": { kind: "SLO", idParam: "id" },
};

/** Procedures that write, but nothing a manifest declares. */
const NOT_IN_A_MANIFEST = new Set([
  "anomaly.muteAnomalyNotification",
  "dependency.saveNodePositions",
  "satellite.rotateSatelliteToken",
]);

const contractProcedure = z.object({
  "~orpc": z.object({
    meta: z.looseObject({
      gitops: z.object({ kind: z.string(), idParam: z.string() }).optional(),
    }),
    inputSchema: z.unknown().optional(),
  }),
});

const procedures = Object.entries({
  anomaly: anomalyContract,
  automation: automationContract,
  dependency: dependencyContract,
  satellite: satelliteContract,
  slo: sloContract,
}).flatMap(([plugin, contract]) =>
  Object.entries(contract).map(([name, procedure]) => ({
    id: `${plugin}.${name}`,
    ...contractProcedure.parse(procedure)["~orpc"],
  })),
);

describe("procedures that change what a manifest manages", () => {
  it("are exactly the ones that declare the lock", () => {
    const declared = procedures.flatMap(({ id, meta }) =>
      meta.gitops ? [[id, meta.gitops] as const] : [],
    );
    expect(Object.fromEntries(declared)).toEqual(LOCKED);
  });

  it("name an id their input has", () => {
    for (const { id, meta, inputSchema } of procedures) {
      if (!meta.gitops) continue;
      if (!(inputSchema instanceof z.ZodObject)) throw new Error(`${id} has no object input`);
      expect(Object.keys(inputSchema.shape), id).toContain(meta.gitops.idParam);
    }
  });

  it("include every update, removal and switch", () => {
    const writes = procedures
      .map(({ id }) => id)
      .filter((id) => /\.(update|delete|toggle|rotate|save|mute)[A-Z]/.test(id));
    expect(writes.filter((id) => !(id in LOCKED) && !NOT_IN_A_MANIFEST.has(id))).toEqual([]);
  });
});
