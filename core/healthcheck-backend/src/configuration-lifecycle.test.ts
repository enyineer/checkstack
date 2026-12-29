import { describe, expect, it } from "bun:test";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Hook } from "@checkstack/common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import {
  announceConfigurationsUpdated,
  removeSystemAndAnnounce,
  scrubMissingSatellites,
  scrubSatelliteAndAnnounce,
} from "./configuration-lifecycle";

const TX = { execute: async () => {} };

function recorder() {
  const emitted: Array<{ id: string; payload: unknown; tx: unknown }> = [];
  const emitHook: EmitHookFn = async ({ hook, payload, tx }) => {
    emitted.push({ id: (hook as Hook<unknown>).id, payload, tx });
  };
  return { emitted, emitHook };
}

/** A scrub that rewrote the given ids, running the hook on `TX` like the service. */
function fakeScrub({
  defaultsConfigurationIds,
  assignmentConfigurationIds,
  fail,
}: {
  defaultsConfigurationIds: string[];
  assignmentConfigurationIds: string[];
  fail?: boolean;
}) {
  return {
    scrubSatelliteFromAssociations: async (
      _satelliteId: string,
      options?: {
        inTransaction?: (args: {
          tx: never;
          defaultsConfigurationIds: string[];
          assignmentConfigurationIds: string[];
        }) => Promise<void>;
      },
    ) => {
      const scrubbed = { defaultsConfigurationIds, assignmentConfigurationIds };
      await options?.inTransaction?.({ tx: TX as never, ...scrubbed });
      if (fail) throw new Error("write failed");
      return scrubbed;
    },
  };
}

describe("configuration lifecycle outside the mutation path", () => {
  it("announces the updated ids with the changed fields, and nothing for no ids", async () => {
    const { emitted, emitHook } = recorder();
    await announceConfigurationsUpdated({ emitHook, ids: ["c1", "c2"], changedFields: ["config"], tx: TX });
    await announceConfigurationsUpdated({ emitHook, ids: [], changedFields: ["config"], tx: TX });
    expect(emitted).toEqual([
      {
        id: "core.resource.updated",
        payload: {
          resourceType: healthCheckResourceTypes.configuration,
          ids: ["c1", "c2"],
          changedFields: ["config"],
        },
        tx: TX,
      },
    ]);
  });

  it("a deleted system announces the checks that were assigned to it", async () => {
    const { emitted, emitHook } = recorder();
    await removeSystemAndAnnounce({
      service: {
        removeAllSystemAssociations: async (_systemId, options) => {
          await options?.inTransaction?.({ tx: TX as never, configurationIds: ["c1", "c2"] });
        },
      },
      emitHook,
      systemId: "s1",
    });
    expect(emitted).toEqual([
      {
        id: "core.resource.updated",
        payload: {
          resourceType: healthCheckResourceTypes.configuration,
          ids: ["c1", "c2"],
          changedFields: ["assignments"],
        },
        tx: TX,
      },
    ]);
  });

  it("a removed satellite announces the defaults it rewrote and the assignments it rewrote", async () => {
    const { emitted, emitHook } = recorder();
    await scrubSatelliteAndAnnounce({
      service: fakeScrub({
        defaultsConfigurationIds: ["c1"],
        assignmentConfigurationIds: ["c2", "c3"],
      }),
      emitHook,
      satelliteId: "sat-1",
    });
    expect(emitted.map((e) => (e.payload as { changedFields: string[] }).changedFields)).toEqual([
      ["assignmentDefaults"],
      ["assignments"],
    ]);
    expect(emitted.map((e) => (e.payload as { ids: string[] }).ids)).toEqual([
      ["c1"],
      ["c2", "c3"],
    ]);
    // Both events are recorded through the transaction the scrub wrote on.
    expect(emitted.map((e) => e.tx)).toEqual([TX, TX]);
  });

  it("a scrub whose write fails rejects, so its events roll back with it", async () => {
    const { emitHook } = recorder();
    await expect(
      scrubSatelliteAndAnnounce({
        service: fakeScrub({
          defaultsConfigurationIds: ["c1"],
          assignmentConfigurationIds: [],
          fail: true,
        }),
        emitHook,
        satelliteId: "sat-1",
      }),
    ).rejects.toThrow("write failed");
  });

  it("a removed satellite nothing referenced announces nothing", async () => {
    const { emitted, emitHook } = recorder();
    await scrubSatelliteAndAnnounce({
      service: fakeScrub({
        defaultsConfigurationIds: [],
        assignmentConfigurationIds: [],
      }),
      emitHook,
      satelliteId: "sat-1",
    });
    expect(emitted).toEqual([]);
  });
});

describe("satellites deleted before they were scrubbed", () => {
  const service = () => {
    const scrubbed: string[] = [];
    return {
      scrubbed,
      getReferencedSatelliteIds: async () => ["here", "gone"],
      scrubSatelliteFromAssociations: async (satelliteId: string) => {
        scrubbed.push(satelliteId);
        return { defaultsConfigurationIds: [], assignmentConfigurationIds: [] };
      },
    };
  };

  it("are removed, and the others stay", async () => {
    const s = service();
    await scrubMissingSatellites({
      service: s,
      emitHook: recorder().emitHook,
      readSatellites: async () => [{ id: "here" }],
    });
    expect(s.scrubbed).toEqual(["gone"]);
  });

  it("nothing is removed when the satellites cannot be read", async () => {
    const s = service();
    await expect(
      scrubMissingSatellites({
        service: s,
        emitHook: recorder().emitHook,
        readSatellites: async () => {
          throw new Error("unreachable");
        },
      }),
    ).rejects.toThrow("unreachable");
    expect(s.scrubbed).toEqual([]);
  });
});
