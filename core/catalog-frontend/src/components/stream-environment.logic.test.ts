import { describe, expect, it } from "bun:test";
import {
  buildEnvironmentChoices,
  buildEnvironmentFilterOptions,
  environmentCellLabel,
  environmentFilterValue,
  fromEnvironmentSelectValue,
  NO_ENVIRONMENT_FILTER_VALUE,
  NO_STREAM_ENVIRONMENT,
  toEnvironmentSelectValue,
} from "./stream-environment.logic";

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

describe("stream environment select mapping", () => {
  it("maps no environment to the sentinel and back", () => {
    expect(toEnvironmentSelectValue({ environmentId: null })).toBe(
      NO_STREAM_ENVIRONMENT,
    );
    expect(toEnvironmentSelectValue({ environmentId: undefined })).toBe(
      NO_STREAM_ENVIRONMENT,
    );
    expect(
      fromEnvironmentSelectValue({ value: NO_STREAM_ENVIRONMENT }),
    ).toBeNull();
  });

  it("round-trips a real environment id", () => {
    const value = toEnvironmentSelectValue({ environmentId: "env-1" });
    expect(value).toBe("env-1");
    expect(fromEnvironmentSelectValue({ value })).toBe("env-1");
  });
});

describe("buildEnvironmentChoices", () => {
  const environments = [
    { id: "b", name: "Staging" },
    { id: "a", name: "Production" },
  ];

  it("sorts by name", () => {
    expect(
      buildEnvironmentChoices({ environments, currentId: null }).map(
        (c) => c.id,
      ),
    ).toEqual(["a", "b"]);
  });

  it("keeps a current environment the catalog no longer lists", () => {
    const choices = buildEnvironmentChoices({
      environments,
      currentId: "gone",
    });
    expect(choices.at(-1)).toEqual({ id: "gone", name: "Unknown environment" });
  });

  it("does not duplicate a listed current environment", () => {
    expect(
      buildEnvironmentChoices({ environments, currentId: "a" }),
    ).toHaveLength(2);
  });
});
