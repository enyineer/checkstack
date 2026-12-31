import { mock } from "bun:test";
import type { SystemHealthStatus } from "@checkstack/healthcheck-common";
import type { SloDowntimeEvent, SloObjective } from "@checkstack/slo-common";
import { aggregateWindowedDowntime } from "./downtime-window";
import type { SloService } from "./service";
import { SloEngine } from "./slo-engine";

export const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

export function createObjective(
  overrides: Partial<SloObjective> = {},
): SloObjective {
  return {
    id: "obj-1",
    systemId: "api",
    healthCheckConfigurationId: null,
    target: 99.9,
    windowDays: 30,
    dependencyExclusion: "strict",
    excludedDependencyIds: [],
    excludeMaintenanceWindows: false,
    burnRateThresholds: {
      warningPercent: 50,
      criticalPercent: 80,
      fastBurnMultiplier: 5,
    },
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  };
}

/** SloService over an array: the same rules as the queries, no database. */
export function createMemoryService({
  objectives,
  events = [],
}: {
  objectives: SloObjective[];
  events?: SloDowntimeEvent[];
}) {
  let nextId = 1;
  const isOpen = (event: SloDowntimeEvent) => event.endTime === null;
  const service = {
    listObjectives: async () => objectives,
    getObjective: async ({ id }: { id: string }) =>
      objectives.find((objective) => objective.id === id),
    getObjectivesForSystem: async ({ systemId }: { systemId: string }) =>
      objectives.filter((objective) => objective.systemId === systemId),
    getObjectivesForCheck: async (args: {
      systemId: string;
      configurationId: string;
    }) =>
      objectives.filter(
        (objective) =>
          objective.systemId === args.systemId &&
          objective.healthCheckConfigurationId === args.configurationId,
      ),
    listObjectiveIdsWithOpenDowntime: async () => [
      ...new Set(events.filter((event) => isOpen(event)).map((event) => event.objectiveId)),
    ],
    listObjectivesWithOpenDowntimeAffectedBy: async (args: {
      upstreamSystemId: string;
      downstreamSystemIds: string[];
    }) =>
      objectives.filter(
        (objective) =>
          events.some((event) => event.objectiveId === objective.id && isOpen(event)) &&
          (args.downstreamSystemIds.includes(objective.systemId) ||
            objective.excludedDependencyIds?.includes(args.upstreamSystemId)),
      ),
    getOpenDowntimeEventsForObjective: async (args: { objectiveId: string }) =>
      events.filter((event) => event.objectiveId === args.objectiveId && isOpen(event)),
    hasDowntimeAt: async ({ objectiveId, at }: { objectiveId: string; at: Date }) =>
      events.some(
        (event) =>
          event.objectiveId === objectiveId &&
          (event.endTime === null ||
            event.startTime.getTime() === at.getTime() ||
            (event.startTime <= at && event.endTime > at)),
      ),
    openDowntimeEvent: mock(
      async (args: Parameters<SloService["openDowntimeEvent"]>[0]) => {
        const event: SloDowntimeEvent = {
          id: `evt-${nextId++}`,
          objectiveId: args.objectiveId,
          systemId: args.systemId,
          startTime: args.startTime ?? new Date(),
          endTime: null,
          durationSeconds: null,
          attributionType: args.attributionType,
          upstreamSystemId: args.upstreamSystemId ?? null,
          upstreamSystemName: null,
          source: args.source ?? "healthcheck",
        };
        events.push(event);
        return event;
      },
    ),
    closeDowntimeEvent: async ({ id, endTime }: { id: string; endTime?: Date }) => {
      const event = events.find((candidate) => candidate.id === id);
      if (!event || event.endTime) return;
      event.endTime = endTime ?? new Date();
      return event;
    },
    splitDowntimeEvent: async (
      args: Parameters<SloService["splitDowntimeEvent"]>[0],
    ) => {
      const event = events.find((candidate) => candidate.id === args.id);
      if (!event || event.endTime) return false;
      const cause = {
        attributionType: args.attributionType,
        upstreamSystemId: args.upstreamSystemId,
      };
      if (args.at <= event.startTime) {
        Object.assign(event, cause);
        return true;
      }
      event.endTime = args.at;
      events.push({
        ...event,
        ...cause,
        id: `evt-${nextId++}`,
        startTime: args.at,
        endTime: null,
      });
      return true;
    },
    getDowntimeForWindow: async (
      args: Parameters<SloService["getDowntimeForWindow"]>[0],
    ) =>
      aggregateWindowedDowntime({
        events: events.filter(
          (event) =>
            event.objectiveId === args.objectiveId &&
            (args.includeOpen || event.endTime !== null),
        ),
        windowStart: args.windowStart,
        windowEnd: args.windowEnd,
        now: args.windowEnd,
        maintenanceWindows: args.maintenanceWindows,
      }),
  };
  return { service: service as unknown as SloService, events, openDowntimeEvent: service.openDowntimeEvent };
}

/** An engine over the memory service and a settable world. */
export function createEngineHarness({
  objectives = [createObjective()],
  events,
  dependencies = {},
  advisoryLock,
}: {
  objectives?: SloObjective[];
  events?: SloDowntimeEvent[];
  /** System id to the ids of the systems it depends on. */
  dependencies?: Record<string, string[]>;
  advisoryLock?: ConstructorParameters<typeof SloEngine>[0]["advisoryLock"];
} = {}) {
  const memory = createMemoryService({ objectives, events });
  const broadcast = mock(async (_args: { signal: unknown; payload: unknown }) => {});
  const engine = new SloEngine({
    service: memory.service,
    signalService: { broadcast } as never,
    logger: silentLogger as never,
    advisoryLock,
  });
  const world = {
    status: {} as Record<string, SystemHealthStatus>,
    checks: {} as Record<string, SystemHealthStatus>,
    healthFails: false,
    recoveredAt: null as Date | null,
  };
  const readHealth = mock(async (systemId: string) => {
    if (world.healthFails) throw new Error("health is not available");
    return {
      status: world.status[systemId] ?? "unknown",
      checkStatuses: Object.entries(world.checks).map(([configurationId, status]) => ({
        configurationId,
        status,
      })),
    };
  });
  const recoveryTime = mock(async () => world.recoveredAt);
  engine.setHealthReader(readHealth);
  engine.setUpstreamResolver(async (systemId) => dependencies[systemId] ?? []);
  engine.setRecoveryTimeResolver(recoveryTime);
  return { engine, world, readHealth, recoveryTime, broadcast, ...memory };
}
