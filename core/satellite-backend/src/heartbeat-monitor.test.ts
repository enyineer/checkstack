import { describe, it, expect, mock, beforeEach } from "bun:test";
import {
  HeartbeatMonitor,
  hasLostHeartbeat,
  type SatelliteHeartbeatEntitySink,
  type SatelliteOfflineNotifier,
} from "./heartbeat-monitor";
import {
  createMockLogger,
  createMockSignalService,
  type MockSignalService,
} from "@checkstack/test-utils-backend";
import {
  SATELLITE_STATUS_CHANGED,
  OFFLINE_THRESHOLD_MS,
} from "@checkstack/satellite-common";
import type { SatelliteService } from "./service";
import type { SatelliteConnectionEvent } from "./entity";

type LivenessRow = {
  id: string;
  name: string;
  region: string;
  lastHeartbeatAt: Date | null;
  lastConnectionEvent: SatelliteConnectionEvent | null;
  lastConnectionEventAt?: Date | null;
  offlineThresholdMs?: number | null;
};

function makeEntitySink(): {
  sink: SatelliteHeartbeatEntitySink;
  mirrors: string[];
} {
  const mirrors: string[] = [];
  return {
    sink: {
      mirror: mock(async (id: string) => {
        mirrors.push(id);
      }),
    },
    mirrors,
  };
}

/**
 * Mock the service's durable liveness read. The array is captured by reference
 * so a test can mutate it (e.g. flip `lastConnectionEvent` to "heartbeat_lost"
 * to simulate the idempotent durable write) between `checkHeartbeats` calls.
 */
const createMockSatelliteService = (rows: LivenessRow[]): SatelliteService =>
  ({
    listConnectionLiveness: mock(async () => rows),
  }) as unknown as SatelliteService;

const recentHeartbeat = () => new Date(Date.now() - 5_000);
const agedHeartbeat = () => new Date(Date.now() - OFFLINE_THRESHOLD_MS - 10_000);

describe("HeartbeatMonitor", () => {
  let signalService: MockSignalService;
  let logger: ReturnType<typeof createMockLogger>;

  beforeEach(() => {
    signalService = createMockSignalService();
    logger = createMockLogger();
  });

  it("does NOT detect a lost edge for an online (recent heartbeat) satellite", async () => {
    const service = createMockSatelliteService([
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: recentHeartbeat(),
        lastConnectionEvent: "connected",
      },
    ]);
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink);

    await monitor.checkHeartbeats();

    expect(mirrors).toHaveLength(0);
    expect(signalService.getRecordedSignals()).toHaveLength(0);
  });

  it("detects heartbeat_lost from DURABLE state with NO prior in-memory knowledge", async () => {
    // The core horizontal-scale property: a fresh monitor (empty heap, as on a
    // pod that never saw this satellite online) still detects the online→offline
    // edge purely from the durable (agedHeartbeat + lastConnectionEvent:
    // "connected") row, mirrors heartbeat_lost, and broadcasts.
    const service = createMockSatelliteService([
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: agedHeartbeat(),
        lastConnectionEvent: "connected",
      },
    ]);
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink);

    await monitor.checkHeartbeats();

    expect(mirrors).toEqual(["sat-1"]);

    const recorded = signalService.getRecordedSignalsById(
      SATELLITE_STATUS_CHANGED.id,
    );
    expect(recorded).toHaveLength(1);
    expect(recorded[0].payload).toEqual({
      satelliteId: "sat-1",
      status: "offline",
      name: "eu-west",
      region: "eu-west-1",
    });
  });

  it("is idempotent: re-running after the durable flip is a no-op (any pod, redelivery)", async () => {
    const rows: LivenessRow[] = [
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: agedHeartbeat(),
        lastConnectionEvent: "connected",
      },
    ];
    const service = createMockSatelliteService(rows);
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink);

    // First check detects + mirrors the edge.
    await monitor.checkHeartbeats();
    expect(mirrors).toEqual(["sat-1"]);

    // Simulate the durable write the mirror performed: lastConnectionEvent is
    // now "heartbeat_lost". A re-run (same pod OR another pod, since the
    // predicate is over durable state) detects nothing more.
    rows[0] = { ...rows[0], lastConnectionEvent: "heartbeat_lost" };
    await monitor.checkHeartbeats();
    expect(mirrors).toEqual(["sat-1"]); // still just one

    // A SECOND pod with a fresh (empty) monitor likewise sees a no-op.
    const { sink: sink2, mirrors: mirrors2 } = makeEntitySink();
    const monitor2 = new HeartbeatMonitor(service, signalService, logger, sink2);
    await monitor2.checkHeartbeats();
    expect(mirrors2).toHaveLength(0);
  });

  it("does NOT mirror the offline→online edge (the WS handler owns reconnect)", async () => {
    // A satellite that reconnected: recent heartbeat, lastConnectionEvent already
    // "connected". Nothing for the monitor to do — and crucially it must not
    // treat a heartbeat_lost→connected transition as a lost edge.
    const service = createMockSatelliteService([
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: recentHeartbeat(),
        lastConnectionEvent: "connected",
      },
    ]);
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink);

    await monitor.checkHeartbeats();
    expect(mirrors).toHaveLength(0);
  });

  it("does NOT detect a lost edge for a satellite that disconnected cleanly moments ago", async () => {
    // Clean disconnect set lastConnectionEvent="disconnected" and nulled the
    // heartbeat: status is offline, but a restart reconnects well within the
    // offline threshold, so this is not (yet) a lost satellite.
    const service = createMockSatelliteService([
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: null,
        lastConnectionEvent: "disconnected",
        lastConnectionEventAt: new Date(Date.now() - 5_000),
      },
    ]);
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink);

    await monitor.checkHeartbeats();
    expect(mirrors).toHaveLength(0);
    expect(signalService.getRecordedSignals()).toHaveLength(0);
  });

  it("does NOT detect a lost edge for a never-connected satellite", async () => {
    const service = createMockSatelliteService([
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: null,
        lastConnectionEvent: null,
      },
    ]);
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink);

    await monitor.checkHeartbeats();
    expect(mirrors).toHaveLength(0);
    expect(signalService.getRecordedSignals()).toHaveLength(0);
  });

  it("broadcasts the offline edge only once per pod across back-to-back checks", async () => {
    const rows: LivenessRow[] = [
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: agedHeartbeat(),
        lastConnectionEvent: "connected",
      },
    ];
    const service = createMockSatelliteService(rows);
    const { sink } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink);

    // Two checks BEFORE the durable flip lands (e.g. mirror failed once). The
    // broadcast-dedup set suppresses a second broadcast from THIS pod.
    await monitor.checkHeartbeats();
    await monitor.checkHeartbeats();

    expect(
      signalService.getRecordedSignalsById(SATELLITE_STATUS_CHANGED.id),
    ).toHaveLength(1);
  });

  it("works without an entity sink (broadcast-only)", async () => {
    const service = createMockSatelliteService([
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: agedHeartbeat(),
        lastConnectionEvent: "connected",
      },
    ]);
    const monitor = new HeartbeatMonitor(service, signalService, logger);

    await monitor.checkHeartbeats();

    expect(
      signalService.wasSignalEmitted(SATELLITE_STATUS_CHANGED.id),
    ).toBe(true);
  });

  it("GUARD: a satellite that disconnected cleanly and stayed away past its threshold is lost", async () => {
    const reports: string[] = [];
    const notifier: SatelliteOfflineNotifier = {
      notifyOffline: async ({ satelliteId }) => {
        reports.push(satelliteId);
      },
    };
    const service = createMockSatelliteService([
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: null,
        lastConnectionEvent: "disconnected",
        lastConnectionEventAt: new Date(Date.now() - OFFLINE_THRESHOLD_MS - 10_000),
      },
    ]);
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(service, signalService, logger, sink, notifier);
    await monitor.checkHeartbeats();
    expect(reports).toEqual(["sat-1"]);
    expect(mirrors).toEqual(["sat-1"]);
  });

  it("GUARD: a failed problem report skips the flip, so the next check retries both", async () => {
    const rows: LivenessRow[] = [
      {
        id: "sat-1",
        name: "eu-west",
        region: "eu-west-1",
        lastHeartbeatAt: agedHeartbeat(),
        lastConnectionEvent: "connected",
      },
    ];
    let failNext = true;
    const reports: string[] = [];
    const notifier: SatelliteOfflineNotifier = {
      notifyOffline: async ({ satelliteId }) => {
        if (failNext) {
          failNext = false;
          throw new Error("db down");
        }
        reports.push(satelliteId);
      },
    };
    const { sink, mirrors } = makeEntitySink();
    const monitor = new HeartbeatMonitor(
      createMockSatelliteService(rows),
      signalService,
      logger,
      sink,
      notifier,
    );
    await monitor.checkHeartbeats();
    expect(mirrors).toEqual([]);
    expect(logger.error).toHaveBeenCalled();
    await monitor.checkHeartbeats();
    expect(reports).toEqual(["sat-1"]);
    expect(mirrors).toEqual(["sat-1"]);
  });

  it("hasLostHeartbeat: connected and offline, or disconnected longer than the threshold", () => {
    const now = Date.now();
    const base = {
      status: "offline" as const,
      lastConnectionEventAt: null,
      offlineThresholdMs: null,
      now,
    };
    expect(hasLostHeartbeat({ ...base, lastConnectionEvent: "connected" })).toBe(true);
    expect(hasLostHeartbeat({ ...base, status: "online", lastConnectionEvent: "connected" })).toBe(false);
    expect(hasLostHeartbeat({ ...base, lastConnectionEvent: "heartbeat_lost" })).toBe(false);
    expect(hasLostHeartbeat({ ...base, lastConnectionEvent: null })).toBe(false);
    // Disconnected without an edge time (never written by this release): not lost.
    expect(hasLostHeartbeat({ ...base, lastConnectionEvent: "disconnected" })).toBe(false);
    const disconnectedAt = (ago: number) => ({
      ...base,
      lastConnectionEvent: "disconnected" as const,
      lastConnectionEventAt: new Date(now - ago),
    });
    expect(hasLostHeartbeat(disconnectedAt(OFFLINE_THRESHOLD_MS - 1))).toBe(false);
    expect(hasLostHeartbeat(disconnectedAt(OFFLINE_THRESHOLD_MS + 1))).toBe(true);
    // The satellite's own threshold wins over the default.
    expect(
      hasLostHeartbeat({ ...disconnectedAt(OFFLINE_THRESHOLD_MS + 1), offlineThresholdMs: 10 * 60_000 }),
    ).toBe(false);
  });
});
