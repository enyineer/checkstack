import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import type { SignalService } from "@checkstack/signal-common";
import type { ProblemMuteHandle, ProblemMuteSource } from "@checkstack/problems-backend-api";
import { MAINTENANCE_UPDATED } from "@checkstack/maintenance-common";
import { createSignal } from "@checkstack/signal-common";
import { z } from "zod";
import { wireMaintenanceProblems, withMuteEnded } from "./problems";


function signals() {
  const broadcast = mock(async () => {});
  const service: SignalService = {
    broadcast,
    sendToUser: async () => {},
    sendToUsers: async () => {},
    sendToAuthorizedUsers: async () => {},
  };
  return { service, broadcast };
}

const OTHER = createSignal({
  pluginMetadata: testPluginMetadata({ pluginId: "other" }),
  event: "x",
  scope: "plugin",
  payloadSchema: z.object({ maintenanceId: z.string() }),
});

describe("maintenance mute source", () => {
  it("mutes a system's problems while a suppressing window is in progress", async () => {
    let source: ProblemMuteSource | undefined;
    wireMaintenanceProblems({
      muteSources: {
        register: ({ source: registered }) => {
          source = registered;
          return { ended: async () => {} };
        },
      },
      service: {
        findSuppressingMaintenance: async (systemId) =>
          systemId === "sys-1" ? { id: "m1", title: "DB upgrade" } : null,
      },
    });
    expect(source?.id).toBe("window");
    expect(await source?.mutedFor({ kindId: "k", systemId: "sys-1", environmentId: null })).toEqual({
      id: "m1",
      label: "DB upgrade",
    });
    expect(await source?.mutedFor({ kindId: "k", systemId: "sys-2", environmentId: null })).toBeNull();
    expect(await source?.mutedFor({ kindId: "k", systemId: null, environmentId: null })).toBeNull();
  });
});

describe("withMuteEnded", () => {
  it("re-asks the window's mute after every maintenance.updated broadcast", async () => {
    const { service, broadcast } = signals();
    const ended = mock<ProblemMuteHandle["ended"]>(async () => {});
    const wrapped = withMuteEnded({ signalService: service, mute: { ended }, logger: { warn: () => {} } });
    await wrapped.broadcast({
      signal: MAINTENANCE_UPDATED,
      payload: { maintenanceId: "m1", systemIds: ["sys-1"], action: "updated" },
    });
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith({ muteId: "m1" });
  });

  it("ignores other signals", async () => {
    const { service } = signals();
    const ended = mock<ProblemMuteHandle["ended"]>(async () => {});
    const wrapped = withMuteEnded({ signalService: service, mute: { ended }, logger: { warn: () => {} } });
    await wrapped.broadcast({
      signal: OTHER,
      payload: { maintenanceId: "m1" },
    });
    expect(ended).not.toHaveBeenCalled();
  });

  it("a failing mute never fails the write that broadcast", async () => {
    const { service } = signals();
    const warn = mock(() => {});
    const wrapped = withMuteEnded({
      signalService: service,
      mute: {
        ended: async () => {
          throw new Error("db down");
        },
      },
      logger: { warn },
    });
    await wrapped.broadcast({
      signal: MAINTENANCE_UPDATED,
      payload: { maintenanceId: "m1", systemIds: [], action: "updated" },
    });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
