import { describe, expect, it } from "bun:test";
import {
  DEFAULT_FINDABILITY_SETTINGS,
  FindabilityCounterSchema,
  FindabilitySettingsSchema,
  MAX_BUCKET_LENGTH,
  RecordFindabilityInputSchema,
  normalizeSearchTerm,
  notFoundPathPattern,
} from "./findability";

describe("normalizeSearchTerm", () => {
  it("lowercases and collapses whitespace", () => {
    expect(normalizeSearchTerm({ query: "  Health   CHECKS " })).toBe(
      "health checks",
    );
  });

  it("masks digit runs so ids and numbers collapse into one bucket", () => {
    expect(normalizeSearchTerm({ query: "INC-1234" })).toBe("inc-#");
    expect(normalizeSearchTerm({ query: "10.0.0.12" })).toBe("#.#.#.#");
  });

  it("masks uuid-like tokens as a whole", () => {
    expect(
      normalizeSearchTerm({
        query: "system 123e4567-e89b-12d3-a456-426614174000",
      }),
    ).toBe("system #");
  });

  it("truncates to the bucket length", () => {
    const term = normalizeSearchTerm({ query: "a".repeat(200) });
    expect(term.length).toBe(MAX_BUCKET_LENGTH);
  });

  it("returns empty for a blank query", () => {
    expect(normalizeSearchTerm({ query: "   " })).toBe("");
  });
});

describe("notFoundPathPattern", () => {
  it("keeps only the first segment", () => {
    expect(notFoundPathPattern({ pathname: "/incidents/abc-123/edit" })).toBe(
      "/incidents/*",
    );
    expect(notFoundPathPattern({ pathname: "/old-page" })).toBe("/old-page");
  });

  it("strips characters outside the safe set", () => {
    expect(notFoundPathPattern({ pathname: "/Foo%20Bar" })).toBe("/foo20bar");
  });

  it("maps the root to /", () => {
    expect(notFoundPathPattern({ pathname: "/" })).toBe("/");
  });
});

describe("findability schemas", () => {
  it("defaults to off", () => {
    expect(DEFAULT_FINDABILITY_SETTINGS.enabled).toBe(false);
    expect(DEFAULT_FINDABILITY_SETTINGS.recordSearchTerms).toBe(false);
    expect(
      FindabilitySettingsSchema.safeParse(DEFAULT_FINDABILITY_SETTINGS).success,
    ).toBe(true);
  });

  it("rejects route ids with unsafe characters", () => {
    expect(
      FindabilityCounterSchema.safeParse({
        metric: "page_view",
        routeId: "/systems/abc",
        bucket: "",
        count: 1,
        totalMs: 0,
      }).success,
    ).toBe(false);
  });

  it("caps the batch size", () => {
    const counter = {
      metric: "page_view",
      routeId: "catalog.systems",
      bucket: "",
      count: 1,
      totalMs: 0,
    };
    expect(
      RecordFindabilityInputSchema.safeParse({
        counters: Array.from({ length: 201 }, () => counter),
      }).success,
    ).toBe(false);
  });
});
