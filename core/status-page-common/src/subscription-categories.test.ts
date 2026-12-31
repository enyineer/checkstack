import { describe, expect, test } from "bun:test";
import {
  clampSubscriptionCategories,
  clampSubscriptionSystemIds,
  defaultSubscriptionCategories,
  type SubscriptionCategoryDescriptor,
} from "./subscription-categories";

const available: SubscriptionCategoryDescriptor[] = [
  { id: "incident.incident", label: "Incidents", defaultEnabled: true },
  { id: "maintenance.maintenance", label: "Maintenance", defaultEnabled: true },
  { id: "healthcheck.health", label: "Health", defaultEnabled: false },
];

describe("defaultSubscriptionCategories", () => {
  test("lists only the default-enabled categories", () => {
    expect(defaultSubscriptionCategories({ available })).toEqual([
      "incident.incident",
      "maintenance.maintenance",
    ]);
  });
});

describe("clampSubscriptionCategories", () => {
  test("keeps valid categories, dropping unknowns and duplicates", () => {
    expect(
      clampSubscriptionCategories({
        raw: ["incident.incident", "bogus.x", "incident.incident", "healthcheck.health"],
        available,
      }),
    ).toEqual(["incident.incident", "healthcheck.health"]);
  });

  test("drops the pre-qualification ids", () => {
    expect(
      clampSubscriptionCategories({ raw: ["incident"], available }),
    ).toEqual(defaultSubscriptionCategories({ available }));
  });

  test("falls back to defaults when nothing valid is supplied", () => {
    const defaults = defaultSubscriptionCategories({ available });
    expect(clampSubscriptionCategories({ raw: undefined, available })).toEqual(defaults);
    expect(clampSubscriptionCategories({ raw: [], available })).toEqual(defaults);
    expect(clampSubscriptionCategories({ raw: ["nope.x"], available })).toEqual(defaults);
  });
});

describe("clampSubscriptionSystemIds", () => {
  const surfaced = new Set(["a", "b", "c"]);

  test("keeps only surfaced ids (deduped)", () => {
    expect(
      clampSubscriptionSystemIds({ requested: ["a", "x", "a", "b"], surfaced }),
    ).toEqual(["a", "b"]);
  });

  test("returns null (all systems) when none requested", () => {
    expect(clampSubscriptionSystemIds({ requested: undefined, surfaced })).toBeNull();
    expect(clampSubscriptionSystemIds({ requested: [], surfaced })).toBeNull();
  });

  test("returns null when every requested id is not surfaced (no leak)", () => {
    expect(
      clampSubscriptionSystemIds({ requested: ["x", "y"], surfaced }),
    ).toBeNull();
  });
});
