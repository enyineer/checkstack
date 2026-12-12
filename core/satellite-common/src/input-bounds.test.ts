import { describe, expect, test } from "bun:test";
import { CreateSatelliteSchema, SatelliteTagsSchema } from "./schemas";

describe("satellite inputs are bounded", () => {
  test("name and region have a maximum length", () => {
    const base = { name: "eu-1", region: "eu-west-1" };
    expect(CreateSatelliteSchema.safeParse(base).success).toBe(true);
    expect(
      CreateSatelliteSchema.safeParse({ ...base, name: "x".repeat(201) })
        .success,
    ).toBe(false);
    expect(
      CreateSatelliteSchema.safeParse({ ...base, region: "x".repeat(201) })
        .success,
    ).toBe(false);
  });

  test("tags are capped at 50 entries of at most 200 characters", () => {
    const tags = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, "v"]));
    expect(SatelliteTagsSchema.safeParse(tags(50)).success).toBe(true);
    expect(SatelliteTagsSchema.safeParse(tags(51)).success).toBe(false);
    expect(SatelliteTagsSchema.safeParse({ k: "v".repeat(201) }).success).toBe(
      false,
    );
  });
});
