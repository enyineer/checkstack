import { describe, it, expect, mock, beforeEach } from "bun:test";
import { HealthCheckService } from "./service";

/**
 * Tests for getAssignmentsForSatellite run-context population:
 * - assignments carry configName (from the config row's name)
 * - systemName resolves via the optional catalog client
 * - a failed catalog read throws, so a satellite keeps the assignments it has
 */
describe("HealthCheckService.getAssignmentsForSatellite", () => {
  const SATELLITE_ID = "sat-1";

  type Association = {
    systemId: string;
    configurationId: string;
    satelliteIds: string[] | null;
    enabled: boolean;
    environmentIds?: string[] | null;
  };

  type Config = {
    id: string;
    name: string;
    strategyId: string;
    config: Record<string, unknown>;
    collectors: unknown[] | null;
    intervalSeconds: number;
    paused: boolean;
  };

  let associations: Association[] = [];
  let configs: Config[] = [];

  /** One join of the assignments with their checks (its filter: see the IT). */
  function createMockDb() {
    const rows = associations.map((association) => ({
      ...association,
      config: configs.find(({ id }) => id === association.configurationId),
    }));
    const query = {
      from: () => query,
      innerJoin: () => query,
      where: () => query,
      orderBy: async () => rows,
    };
    return { select: mock(() => query) };
  }

  beforeEach(() => {
    associations = [];
    configs = [];
  });

  it("populates configName and resolves systemName via the catalog client", async () => {
    associations = [
      {
        systemId: "system-1",
        configurationId: "config-1",
        satelliteIds: [SATELLITE_ID],
        enabled: true,
      },
    ];
    configs = [
      {
        id: "config-1",
        name: "API health",
        strategyId: "http",
        config: { url: "https://example.com" },
        collectors: null,
        intervalSeconds: 60,
        paused: false,
      },
    ];

    const getSystem = mock(() =>
      Promise.resolve({ id: "system-1", name: "Production API" }),
    );
    const catalogClient = { getSystem, resolveSystemEnvironments: async () => [] } as never;

    const mockDb = createMockDb();
    const service = new HealthCheckService(
      mockDb as never,
      { getStrategy: () => undefined } as never,
      {} as never,
      undefined,
      catalogClient,
    );

    const result = await service.getAssignmentsForSatellite(SATELLITE_ID);

    expect(result).toHaveLength(1);
    expect(result[0].configName).toBe("API health");
    expect(result[0].systemName).toBe("Production API");
    expect(getSystem).toHaveBeenCalledWith({ systemId: "system-1" });
  });

  it("words the system neutrally when no catalog client is provided", async () => {
    associations = [
      {
        systemId: "system-1",
        configurationId: "config-1",
        satelliteIds: [SATELLITE_ID],
        enabled: true,
      },
    ];
    configs = [
      {
        id: "config-1",
        name: "API health",
        strategyId: "http",
        config: {},
        collectors: null,
        intervalSeconds: 30,
        paused: false,
      },
    ];

    const mockDb = createMockDb();
    const service = new HealthCheckService(
      mockDb as never,
      { getStrategy: () => undefined } as never,
      {} as never,
    );

    const result = await service.getAssignmentsForSatellite(SATELLITE_ID);

    expect(result).toHaveLength(1);
    expect(result[0].configName).toBe("API health");
    expect(result[0].systemName).toBe("Unknown system");
  });

  it("throws when the system cannot be read", async () => {
    associations = [
      {
        systemId: "system-1",
        configurationId: "config-1",
        satelliteIds: [SATELLITE_ID],
        enabled: true,
      },
    ];
    configs = [
      {
        id: "config-1",
        name: "API health",
        strategyId: "http",
        config: {},
        collectors: null,
        intervalSeconds: 60,
        paused: false,
      },
    ];

    const getSystem = mock(() => Promise.reject(new Error("catalog down")));
    const catalogClient = { getSystem, resolveSystemEnvironments: async () => [] } as never;

    const mockDb = createMockDb();
    const service = new HealthCheckService(
      mockDb as never,
      { getStrategy: () => undefined } as never,
      {} as never,
      undefined,
      catalogClient,
    );

    await expect(service.getAssignmentsForSatellite(SATELLITE_ID)).rejects.toThrow(
      "catalog down",
    );
  });

  it("sends no check of a system that was just deleted", async () => {
    associations = ["gone", "kept"].map((systemId) => ({
      systemId,
      configurationId: "config-1",
      satelliteIds: [SATELLITE_ID],
      enabled: true,
    }));
    configs = [
      {
        id: "config-1",
        name: "API health",
        strategyId: "http",
        config: {},
        collectors: null,
        intervalSeconds: 60,
        paused: false,
      },
    ];
    const service = new HealthCheckService(
      createMockDb() as never,
      { getStrategy: () => undefined } as never,
      {} as never,
      undefined,
      {
        getSystem: async ({ systemId }: { systemId: string }) =>
          systemId === "kept" ? { id: systemId, name: "Production API" } : null,
        resolveSystemEnvironments: async () => [],
      } as never,
    );
    const result = await service.getAssignmentsForSatellite(SATELLITE_ID);
    expect(result.map(({ systemId }) => systemId)).toEqual(["kept"]);
  });

  it("sends a config stored by an older version in today's shape", async () => {
    associations = [
      { systemId: "system-1", configurationId: "config-1", satelliteIds: [SATELLITE_ID], enabled: true },
    ];
    configs = [
      {
        id: "config-1",
        name: "API health",
        strategyId: "http",
        config: { version: 1, address: "https://example.com" },
        collectors: null,
        intervalSeconds: 60,
        paused: false,
      },
    ];
    const config = {
      parseStoredAssumingV1: async ({ rawData }: { rawData: { address: string } }) => ({
        url: rawData.address,
      }),
    };
    const service = new HealthCheckService(
      createMockDb() as never,
      { getStrategy: () => ({ config }) } as never,
      {} as never,
    );
    const [assignment] = await service.getAssignmentsForSatellite(SATELLITE_ID);
    expect(assignment.config).toEqual({ url: "https://example.com" });
  });

  describe("where the check runs", () => {
    const serviceWith = (resolveSystemEnvironments: () => Promise<unknown[]>) =>
      new HealthCheckService(
        createMockDb() as never,
        { getStrategy: () => undefined } as never,
        {} as never,
        undefined,
        {
          getSystem: async () => ({ id: "system-1", name: "Production API" }),
          resolveSystemEnvironments,
        } as never,
      );
    const assign = (environmentIds: string[] | null) => {
      associations = [
        {
          systemId: "system-1",
          configurationId: "config-1",
          satelliteIds: [SATELLITE_ID],
          enabled: true,
          environmentIds,
        },
      ];
      configs = [
        {
          id: "config-1",
          name: "API health",
          strategyId: "http",
          config: {},
          collectors: null,
          intervalSeconds: 60,
          paused: false,
        },
      ];
    };
    const PROD = { id: "prod", name: "Production", metadata: {} };

    it("sends no assignment when its selected environments are gone", async () => {
      assign(["gone"]);
      expect(await serviceWith(async () => [PROD]).getAssignmentsForSatellite(SATELLITE_ID)).toEqual([]);
    });

    it("sends one env-less run for an assignment without environments", async () => {
      assign([]);
      const [assignment] = await serviceWith(async () => [PROD]).getAssignmentsForSatellite(SATELLITE_ID);
      expect(assignment?.environments).toEqual([]);
    });

    it("throws when the environments cannot be read, so the satellite keeps what it has", async () => {
      assign(null);
      const service = serviceWith(async () => {
        throw new Error("catalog down");
      });
      await expect(service.getAssignmentsForSatellite(SATELLITE_ID)).rejects.toThrow("catalog down");
    });
  });
});
