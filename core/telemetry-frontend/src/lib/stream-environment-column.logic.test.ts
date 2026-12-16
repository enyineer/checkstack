import { describe, expect, it } from "bun:test";
import {
  buildEnvironmentFilterOptions,
  environmentCellLabel,
  environmentFilterValue,
  NO_ENVIRONMENT_FILTER_VALUE,
} from "./stream-environment-column.logic";

describe("environment column helpers", () => {
  const environments = [
    { id: "e2", name: "Staging" },
    { id: "e1", name: "Production" },
  ];

  it("filters by id, and by a shared value for streams without one", () => {
    expect(environmentFilterValue({ environmentId: "e1" })).toBe("e1");
    expect(environmentFilterValue({ environmentId: null })).toBe(
      NO_ENVIRONMENT_FILTER_VALUE,
    );
  });

  it("offers sorted environments, stale ids, then No environment", () => {
    const options = buildEnvironmentFilterOptions({
      environments,
      streamEnvironmentIds: ["e1", "gone", "gone", null],
    });
    expect(options.map((option) => option.label)).toEqual([
      "Production",
      "Staging",
      "Unknown environment",
      "No environment",
    ]);
    expect(options[2]?.value).toBe("gone");
  });

  it("labels the cell by name, unknown, or all environments", () => {
    expect(environmentCellLabel({ environmentId: "e2", environments })).toBe(
      "Staging",
    );
    expect(environmentCellLabel({ environmentId: "gone", environments })).toBe(
      "Unknown environment",
    );
    expect(environmentCellLabel({ environmentId: null, environments })).toBe(
      "All environments",
    );
  });
});
