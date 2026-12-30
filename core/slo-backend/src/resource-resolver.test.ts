import { describe, expect, it } from "bun:test";
import { createSloResourceResolver } from "./resource-resolver";

const resolver = createSloResourceResolver({
  listObjectives: async () => [
    { id: "o1", systemId: "s1", healthCheckConfigurationId: null, target: 99.9, windowDays: 30 },
    { id: "o2", systemId: "s1", healthCheckConfigurationId: "c1", target: 99.9, windowDays: 30 },
    { id: "o3", systemId: "s2", healthCheckConfigurationId: null, target: 99, windowDays: 1 },
  ],
  listSystems: async () => ({
    systems: [
      { id: "s1", name: "Payments" },
      { id: "s2", name: "Search" },
    ],
  }),
  getCheckName: async ({ objective }) => (objective.healthCheckConfigurationId ? "Login" : null),
});

describe("SLO resource names", () => {
  it("names an SLO by its system, promise and check", async () => {
    expect([...(await resolver.resolve({ ids: ["o1", "o2"] })).values()]).toEqual([
      { id: "o1", name: "Payments: 99.9% over 30 days" },
      { id: "o2", name: "Payments: 99.9% over 30 days, Login" },
    ]);
  });

  it("finds SLOs by the system name", async () => {
    const found = await resolver.search({ query: "paym", limit: 10 });
    expect(found.items.map((item) => item.id)).toEqual(["o1", "o2"]);
    expect((await resolver.search({ query: "search", limit: 10 })).items).toEqual([
      { id: "o3", name: "Search: 99% over 1 day" },
    ]);
  });
});
