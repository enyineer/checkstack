import { describe, expect, it } from "bun:test";
import {
  evaluateAssertionSet,
  normalizeAssertionSet,
  validateAssertionSet,
} from "@checkstack/common";
import { requestResultContract } from "@checkstack/healthcheck-http-backend/src/request-collector";
import { HttpHealthCheckStrategy } from "@checkstack/healthcheck-http-backend/src/strategy";
import { HTTP_STRATEGY_ID, presetTemplates } from "./templates";

const contract = requestResultContract.toDto();

function grade({ id, body, statusCode = 200 }: { id: string; body: unknown; statusCode?: number }) {
  const item = presetTemplates.find((template) => template.id === id)?.collectors[0];
  if (!item?.assertions) throw new Error(`no assertions for ${id}`);
  return evaluateAssertionSet({
    set: normalizeAssertionSet(item.assertions),
    result: { statusCode, body: JSON.stringify(body), success: statusCode < 400 },
  }).verdict;
}

describe("preset templates", () => {
  it("target the HTTP strategy by its real qualified id", () => {
    expect(`healthcheck-http.${new HttpHealthCheckStrategy().id}`).toBe(HTTP_STRATEGY_ID);
  });

  it("have unique ids and name only the HTTP request collector", () => {
    const ids = presetTemplates.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of presetTemplates) {
      expect(template.collectors.map((c) => c.collectorId)).toEqual(["healthcheck-http.request"]);
    }
  });

  it("every item's config validates against the request collector and rules against its contract", async () => {
    const { RequestCollector } = await import("@checkstack/healthcheck-http-backend/src/request-collector");
    const collector = new RequestCollector();
    for (const template of presetTemplates) {
      for (const item of template.collectors) {
        expect(() => collector.config.validate(item.config ?? {})).not.toThrow();
        const issues = validateAssertionSet({
          set: normalizeAssertionSet(item.assertions ?? []),
          assertable: contract.assertable,
        });
        expect(issues).toEqual([]);
      }
      const strategy = new HttpHealthCheckStrategy();
      // Basic auth is preselected; the user supplies the credentials.
      expect(() =>
        strategy.config.validate({ ...template.config, authUsername: "user", authPassword: "pass" }),
      ).not.toThrow();
    }
  });

  describe("Elasticsearch or OpenSearch", () => {
    const green = { status: "green", number_of_nodes: 3, unassigned_shards: 0 };
    it("green is healthy, yellow degraded, red unhealthy", () => {
      expect(grade({ id: "elasticsearch-cluster-health", body: green })).toBe("healthy");
      expect(grade({ id: "elasticsearch-cluster-health", body: { ...green, status: "yellow", unassigned_shards: 2 } })).toBe("degraded");
      expect(grade({ id: "elasticsearch-cluster-health", body: { ...green, status: "red" } })).toBe("unhealthy");
    });
    it("unassigned shards on a green cluster still degrade it", () => {
      expect(grade({ id: "elasticsearch-cluster-health", body: { ...green, unassigned_shards: 1 } })).toBe("degraded");
    });
  });

  describe("RabbitMQ", () => {
    it("alarms: ok passes, a failed check fails", () => {
      expect(grade({ id: "rabbitmq-alarms", body: { status: "ok" } })).toBe("healthy");
      expect(grade({ id: "rabbitmq-alarms", body: { status: "failed", reason: "alarm" }, statusCode: 503 })).toBe("unhealthy");
    });
    it("queue: consumers missing is unhealthy, a deep queue degraded", () => {
      expect(grade({ id: "rabbitmq-queue", body: { consumers: 2, messages: 10 } })).toBe("healthy");
      expect(grade({ id: "rabbitmq-queue", body: { consumers: 0, messages: 10 } })).toBe("unhealthy");
      expect(grade({ id: "rabbitmq-queue", body: { consumers: 2, messages: 5000 } })).toBe("degraded");
    });
    it("overview: totals", () => {
      expect(grade({ id: "rabbitmq-overview", body: { object_totals: { consumers: 4 }, queue_totals: { messages: 5 } } })).toBe("healthy");
      expect(grade({ id: "rabbitmq-overview", body: { object_totals: { consumers: 0 }, queue_totals: { messages: 5 } } })).toBe("degraded");
    });
  });
});
