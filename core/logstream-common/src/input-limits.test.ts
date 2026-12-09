import { describe, expect, it } from "bun:test";
import { MAX_RESOURCE_ID_CHARS } from "@checkstack/telemetry-common";
import {
  CreateLogStreamSchema,
  ListPatternsSchema,
  MAX_LOG_SEARCH_TEXT_CHARS,
  SearchEventsSchema,
  SetPatternHiddenSchema,
  UpdateLogStreamSchema,
} from "./index";

const huge = "x".repeat(MAX_RESOURCE_ID_CHARS + 1);

describe("logstream input limits", () => {
  it("bounds stream and pattern ids", () => {
    expect(SearchEventsSchema.safeParse({ streamId: huge }).success).toBe(
      false,
    );
    expect(SearchEventsSchema.safeParse({ streamId: "" }).success).toBe(false);
    expect(
      SetPatternHiddenSchema.safeParse({
        streamId: "s",
        patternId: huge,
        hidden: true,
      }).success,
    ).toBe(false);
  });

  it("bounds the search text and the band filters", () => {
    expect(
      SearchEventsSchema.safeParse({
        streamId: "s",
        text: "x".repeat(MAX_LOG_SEARCH_TEXT_CHARS + 1),
      }).success,
    ).toBe(false);
    expect(
      ListPatternsSchema.safeParse({
        streamId: "s",
        bands: Array.from({ length: 7 }, () => "info"),
      }).success,
    ).toBe(false);
  });

  it("documents the environment id and rejects an empty one", () => {
    expect(
      CreateLogStreamSchema.safeParse({ name: "n", environmentId: "" }).success,
    ).toBe(false);
    expect(
      UpdateLogStreamSchema.safeParse({ environmentId: null }).success,
    ).toBe(true);
    const description = CreateLogStreamSchema.shape.environmentId.description;
    expect(description).toContain("exists in the catalog");
  });
});
