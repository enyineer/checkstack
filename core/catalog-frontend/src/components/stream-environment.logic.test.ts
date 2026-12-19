import { describe, expect, it } from "bun:test";
import {
  buildEnvironmentChoices,
  fromEnvironmentSelectValue,
  NO_STREAM_ENVIRONMENT,
  toEnvironmentSelectValue,
} from "./stream-environment.logic";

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
