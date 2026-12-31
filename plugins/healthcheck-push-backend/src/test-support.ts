import type {
  PushRunRecorder,
  PushSlice,
  PushSliceState,
} from "@checkstack/healthcheck-backend-api";
import type { PushConfig } from "./config";
import type { PushObservation } from "./observation";
import type { PushEndpointRow } from "./schema";
import type { PingStore } from "./ping-handler";
import { hashPushToken } from "./token";

/** A valid push config with overrides (the stored shape of a check). */
export function pushConfig(overrides: Partial<PushConfig> = {}): PushConfig {
  return {
    timeout: 30_000,
    schedule: "interval",
    everyMinutes: 60,
    timezone: "UTC",
    graceSeconds: 300,
    alertBeforeFirstPing: false,
    expectStartPing: false,
    maxRunSeconds: 3600,
    ...overrides,
  };
}

/** An endpoint row with sensible defaults. */
export function endpointRow(overrides: Partial<PushEndpointRow> = {}): PushEndpointRow {
  const now = new Date("2025-01-01T10:00:00Z");
  return {
    id: "ep-1",
    configurationId: "cfg-1",
    systemId: "sys-1",
    environmentId: null,
    tokenHash: "hash",
    tokenCreatedAt: now,
    lastPingAt: null,
    lastPingStatus: null,
    lastPing: null,
    lastStartAt: null,
    nextDeadline: null,
    missedFor: null,
    claimedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/** An in-memory ping store over a clock the test controls. */
export function createFakePingStore({
  token,
  row,
  clock,
}: {
  token: string;
  row: PushEndpointRow;
  clock: { now: Date };
}): PingStore & { row: PushEndpointRow; lookups: string[] } {
  const state = { row: { ...row, tokenHash: hashPushToken({ token }) }, lookups: [] as string[] };
  return {
    get row() {
      return state.row;
    },
    lookups: state.lookups,
    dbNow: async () => clock.now,
    findByTokenHash: async ({ tokenHash }) => {
      state.lookups.push(tokenHash);
      return tokenHash === state.row.tokenHash ? state.row : undefined;
    },
    applyStart: async ({ at, finishBy }) => {
      // The same rule as the statement in `endpoint-store.ts`.
      const { lastStartAt, nextDeadline } = state.row;
      const keeps = lastStartAt && nextDeadline && finishBy && nextDeadline < finishBy;
      state.row = {
        ...state.row,
        lastStartAt: at,
        ...(finishBy && !keeps ? { nextDeadline: finishBy } : {}),
      };
    },
    applyFinish: async ({ observation, at, nextDeadline }) => {
      state.row = {
        ...state.row,
        lastPingAt: at,
        lastPingStatus: observation.status,
        lastPing: observation,
        lastStartAt: null,
        nextDeadline,
      };
    },
  };
}

export interface FakeRecorder extends PushRunRecorder {
  observed: Array<{ slice: PushSlice; observation: PushObservation; observedAt: Date }>;
  missed: Array<{ slice: PushSlice; deadline: Date; message: string }>;
  /** What `getSliceState` answers. */
  state: PushSliceState;
  /** When true, `recordMissedRun` declines (maintenance). */
  inMaintenance: boolean;
  /** When set, `recordMissedRun` throws once. */
  failNextMiss: boolean;
  /** Idempotency keys already recorded. */
  keys: Set<string>;
}

/** A recorder fake that records what it was asked to record. */
export function createFakeRecorder({
  config = pushConfig(),
}: { config?: PushConfig } = {}): FakeRecorder {
  const recorder: FakeRecorder = {
    observed: [],
    missed: [],
    state: {
      kind: "active",
      strategyId: "healthcheck-push.push",
      config: { ...config },
      collectors: [],
    },
    inMaintenance: false,
    failNextMiss: false,
    keys: new Set<string>(),
    getSliceState: async () => recorder.state,
    listSlices: async ({ configurationId, systemId }) => [
      {
        slice: { configurationId, systemId, environmentId: null },
        environmentName: null,
        config: { ...config },
      },
    ],
    recordObservedRun: async ({ slice, observation, observedAt, idempotencyKey }) => {
      if (recorder.state.kind !== "active") return;
      if (idempotencyKey && recorder.keys.has(idempotencyKey)) {
        return { status: "healthy", duplicate: true };
      }
      if (idempotencyKey) recorder.keys.add(idempotencyKey);
      recorder.observed.push({ slice, observation: observation as PushObservation, observedAt });
      return { status: "healthy" };
    },
    recordMissedRun: async ({ slice, deadline, message, idempotencyKey }) => {
      if (recorder.failNextMiss) {
        recorder.failNextMiss = false;
        throw new Error("recording failed");
      }
      if (recorder.state.kind !== "active" || recorder.inMaintenance) return;
      if (idempotencyKey && recorder.keys.has(idempotencyKey)) {
        return { status: "unhealthy", duplicate: true };
      }
      if (idempotencyKey) recorder.keys.add(idempotencyKey);
      recorder.missed.push({ slice, deadline, message });
      return { status: "unhealthy" };
    },
  };
  return recorder;
}
