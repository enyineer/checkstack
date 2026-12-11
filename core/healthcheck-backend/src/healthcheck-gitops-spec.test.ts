import { describe, expect, it } from "bun:test";
import { CreateHealthCheckConfigurationSchema } from "@checkstack/healthcheck-common";
import { healthcheckSpec } from "./healthcheck-gitops-kinds";

/**
 * The Healthcheck kind's spec is derived from the create contract, so a field
 * or bound added there reaches GitOps (and the AI propose tool) at once.
 */
describe("Healthcheck spec is derived from the create contract", () => {
  it("carries every contract field except the envelope's name", () => {
    const expected = Object.keys(CreateHealthCheckConfigurationSchema.shape)
      .filter((key) => key !== "name")
      .map((key) => (key === "strategyId" ? "strategy" : key))
      .toSorted();
    expect(Object.keys(healthcheckSpec.specSchema.shape).toSorted()).toEqual(expected);
  });

  it("uses the contract's bounds", () => {
    const base = { strategy: "healthcheck-http.http", config: {} };
    expect(healthcheckSpec.specSchema.safeParse({ ...base, intervalSeconds: 60 }).success).toBe(true);
    expect(healthcheckSpec.specSchema.safeParse({ ...base, intervalSeconds: 0 }).success).toBe(false);
    expect(healthcheckSpec.specSchema.safeParse({ ...base, intervalSeconds: 1.5 }).success).toBe(false);
  });

  it("collector entries need no id (the reconcile assigns them)", () => {
    const result = healthcheckSpec.specSchema.safeParse({
      strategy: "healthcheck-http.http",
      intervalSeconds: 60,
      config: {},
      collectors: [
        {
          collectorId: "healthcheck-http.request",
          config: {},
          assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("maps the spec back to the contract's keys", async () => {
    const value = await healthcheckSpec.toFormValue({
      spec: { strategy: "healthcheck-http.http", intervalSeconds: 30, config: { url: "x" } },
      resolveRef: async () => undefined,
    });
    expect(value).toEqual({ strategyId: "healthcheck-http.http", intervalSeconds: 30, config: { url: "x" } });
  });
});
