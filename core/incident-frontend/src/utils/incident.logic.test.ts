import { describe, expect, test } from "bun:test";
import { deriveIncidentFieldErrors } from "./incident.logic";

describe("deriveIncidentFieldErrors", () => {
  test("returns an empty map when title and a system are present", () => {
    expect(
      deriveIncidentFieldErrors({ title: "Outage", selectedSystemCount: 1 }),
    ).toEqual({});
  });

  test("flags a blank title", () => {
    expect(
      deriveIncidentFieldErrors({ title: "   ", selectedSystemCount: 1 }),
    ).toEqual({ title: "Enter a title." });
  });

  test("flags no selected systems", () => {
    expect(
      deriveIncidentFieldErrors({ title: "Outage", selectedSystemCount: 0 }),
    ).toEqual({ systems: "Choose at least one system." });
  });

  test("flags both fields when both are invalid", () => {
    expect(
      deriveIncidentFieldErrors({ title: "", selectedSystemCount: 0 }),
    ).toEqual({
      title: "Enter a title.",
      systems: "Choose at least one system.",
    });
  });
});
