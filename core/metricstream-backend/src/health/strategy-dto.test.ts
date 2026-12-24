import { describe, it, expect } from "bun:test";
import { resolveText } from "@checkstack/common";
import { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  HealthCheckStrategyDtoSchema,
  CollectorDtoSchema,
  describeStrategyCategory,
} from "@checkstack/healthcheck-common";
import type * as schema from "../schema";
import type { Storage } from "../storage";
import { MetricStreamHealthStrategy } from "./strategy";
import { MetricWindowCollector } from "./metric-window-collector";

/**
 * Regression guard for the strategy-picker 500: healthcheck's `getStrategies`
 * validates its output against `HealthCheckStrategyDtoSchema`, whose `category`
 * is a lowercase zod ENUM. The base `HealthCheckStrategy` interface types
 * `category` as a bare string, so a wrong value typechecks fine and only
 * explodes at runtime - failing the ENTIRE strategy list and with it all
 * health-check creation. This assembles the DTO the way the healthcheck router
 * does and parses it with the REAL contract schemas.
 */
describe("MetricStreamHealthStrategy DTO conformance", () => {
  const strategy = new MetricStreamHealthStrategy({
    db: {} as unknown as SafeDatabase<typeof schema>,
    storage: {} as unknown as Storage,
  });

  it("declares a well-known category, so it groups under the platform label", () => {
    expect(
      describeStrategyCategory({ category: strategy.category }).label,
    ).toBe("Observability");
  });

  it("assembles into a valid HealthCheckStrategyDto (getStrategies shape)", () => {
    const dto = {
      id: `metricstream.${strategy.id}`,
      displayName: strategy.label,
      description: strategy.description,
      category: strategy.category,
      connectionIsTheCheck: strategy.connectionIsTheCheck,
      example: resolveText(strategy.example),
      categoryLabel: describeStrategyCategory({ category: strategy.category })
        .label,
      categoryOrder: describeStrategyCategory({ category: strategy.category })
        .order,
      setupInstructions:
        strategy.setupInstructions === undefined
          ? undefined
          : String(strategy.setupInstructions),
      configSchema: z.toJSONSchema(strategy.config.schema) as Record<
        string,
        unknown
      >,
      resultSchema: strategy.result
        ? (z.toJSONSchema(strategy.result.schema) as Record<string, unknown>)
        : undefined,
      aggregatedResultSchema: z.toJSONSchema(
        strategy.aggregatedResult.schema,
      ) as Record<string, unknown>,
    };
    expect(() => HealthCheckStrategyDtoSchema.parse(dto)).not.toThrow();
  });
});

/**
 * The SAME regression guard for the collector: `getCollectors` validates its
 * output against `CollectorDtoSchema`, so an enum-ish registration value that
 * violates the DTO would 500 the collector picker (and with it health-check
 * creation). Covers the metric-window collector's real config/result schemas
 * (including the annotated array-of-objects `labelFilters`).
 */
describe("metricstream collector DTO conformance (getCollectors shape)", () => {
  const collector = new MetricWindowCollector();

  it(`${collector.id} assembles into a valid CollectorDto`, () => {
    const dto = {
      id: `metricstream.${collector.id}`,
      displayName: collector.label,
      description: collector.description,
      configSchema: z.toJSONSchema(collector.config.schema) as Record<
        string,
        unknown
      >,
      resultSchema: z.toJSONSchema(collector.result.schema) as Record<
        string,
        unknown
      >,
      aggregatedResultSchema: z.toJSONSchema(
        collector.aggregatedResult.schema,
      ) as Record<string, unknown>,
      allowMultiple: Boolean(collector.allowMultiple),
      result: collector.resultContract.toDto(),
    };
    expect(() => CollectorDtoSchema.parse(dto)).not.toThrow();
  });
});
