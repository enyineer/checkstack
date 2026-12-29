import { describe, expect, it } from "bun:test";
import { createRecoveryTimeResolver, wireSloHealthSource } from "./health-source";

type Deps = Parameters<typeof wireSloHealthSource>[0];
type Client = Deps["healthCheckClient"];

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

/** A history with `[minute, check, status]` runs, filtered like the endpoint. */
function clientWith({
  runs = [],
  inStatusSince = null,
}: {
  runs?: Array<[minute: number, check: string, status: "healthy" | "unhealthy"]>;
  inStatusSince?: Date | null;
}): Client {
  return {
    getSystemHealthStatus: async () => {
      throw new Error("health is not available");
    },
    getHealthState: async () => ({ status: "healthy", inStatusSince }),
    getHistory: async (query: Parameters<Client["getHistory"]>[0]) => {
      const { configurationId, startDate, statusFilter, limit, sortOrder } = query;
      const found = runs
        .map(([minute, check, status]) => ({ check, status, timestamp: at(minute) }))
        .filter(
          (run) =>
            (!configurationId || run.check === configurationId) &&
            (!startDate || run.timestamp >= startDate) &&
            statusFilter?.includes(run.status),
        );
      if (sortOrder === "desc") found.reverse();
      return { runs: found.slice(0, limit), total: found.length };
    },
  } as unknown as Client;
}

/** "db" fails from minute 0 to 9, "http" passes all the time. */
const outage: Array<[number, string, "healthy" | "unhealthy"]> = Array.from(
  { length: 15 },
  (_, minute) => [
    [minute, "http", "healthy"] as [number, string, "healthy"],
    [minute, "db", minute < 10 ? "unhealthy" : "healthy"] as [
      number,
      string,
      "healthy" | "unhealthy",
    ],
  ],
).flat();

const systemQuery = { systemId: "api", configurationId: null, state: "up", since: at(0) } as const;

describe("when an outage ended", () => {
  it("is when the system became healthy, not when a passing check reported", async () => {
    const resolve = createRecoveryTimeResolver({
      healthCheckClient: clientWith({ runs: outage, inStatusSince: at(11) }),
    });
    expect(await resolve(systemQuery)).toEqual(at(11));
  });

  it("ignores a status change from before the outage", async () => {
    const resolve = createRecoveryTimeResolver({
      healthCheckClient: clientWith({ runs: outage, inStatusSince: at(-60) }),
    });
    expect(await resolve(systemQuery)).toEqual(at(9));
  });

  it("is not known when only good results are left", async () => {
    const resolve = createRecoveryTimeResolver({
      healthCheckClient: clientWith({ runs: [[1, "http", "healthy"]] }),
    });
    expect(await resolve(systemQuery)).toBeNull();
  });

  it("is the first good result of the check for an SLO of one check", async () => {
    const resolve = createRecoveryTimeResolver({
      healthCheckClient: clientWith({ runs: outage, inStatusSince: at(14) }),
    });
    expect(await resolve({ ...systemQuery, configurationId: "db" })).toEqual(at(10));
  });

  it("is the last bad result when nothing reports any more", async () => {
    const resolve = createRecoveryTimeResolver({
      healthCheckClient: clientWith({ runs: outage }),
    });
    expect(await resolve({ ...systemQuery, state: "unmeasured" })).toEqual(at(9));
  });
});

describe("wireSloHealthSource", () => {
  it("passes a failed read on and looks up what a system depends on", async () => {
    const wired: Partial<{
      health: (systemId: string) => Promise<unknown>;
      upstreams: (systemId: string) => Promise<string[]>;
    }> = {};
    wireSloHealthSource({
      engine: {
        setHealthReader: (reader) => (wired.health = reader),
        setUpstreamResolver: (resolver) => (wired.upstreams = resolver),
        setRecoveryTimeResolver: () => {},
      },
      healthCheckClient: clientWith({}),
      dependencyClient: {
        listSystemDependencies: async (query: { direction?: string }) => ({
          dependencies:
            query.direction === "upstream"
              ? [{ sourceSystemId: "api", targetSystemId: "database" }]
              : [],
        }),
      } as unknown as Deps["dependencyClient"],
    });
    await expect(wired.health?.("api")).rejects.toThrow("not available");
    expect(await wired.upstreams?.("api")).toEqual(["database"]);
  });
});
