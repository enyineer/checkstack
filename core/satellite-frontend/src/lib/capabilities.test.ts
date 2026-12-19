import { describe, it, expect } from "bun:test";
import {
  toCapabilityBadges,
  hasCapability,
} from "./capabilities";

const described = [
  { id: "telemetry", label: "Telemetry", description: "Forwards telemetry." },
  { id: "telemetry-pull", label: "Telemetry pull", description: "Pulls." },
  { id: "syslog", label: "Syslog", description: "Listens." },
];

describe("toCapabilityBadges", () => {
  it("returns no badges for an empty capability list", () => {
    expect(toCapabilityBadges({ capabilities: [], described })).toEqual([]);
  });

  it("maps an id a plugin described to its served label and description", () => {
    const [badge] = toCapabilityBadges({
      capabilities: ["telemetry-pull"],
      described,
    });
    expect(badge).toEqual({
      id: "telemetry-pull",
      label: "Telemetry pull",
      description: "Pulls.",
      known: true,
    });
  });

  it("orders described capabilities in the served order regardless of advertised order", () => {
    const badges = toCapabilityBadges({
      capabilities: ["syslog", "telemetry", "telemetry-pull"],
      described,
    });
    expect(badges.map((b) => b.id)).toEqual(["telemetry", "telemetry-pull", "syslog"]);
  });

  it("renders every id as its own raw badge while nothing is described", () => {
    expect(
      toCapabilityBadges({ capabilities: ["mystery"], described: [] }),
    ).toEqual([
      { id: "mystery", label: "mystery", description: null, known: false },
    ]);
  });

  it("places undescribed ids after described ones, preserving advertised order", () => {
    const badges = toCapabilityBadges({
      capabilities: ["zeta", "telemetry-pull", "alpha"],
      described,
    });
    expect(badges.map((b) => b.id)).toEqual(["telemetry-pull", "zeta", "alpha"]);
    expect(badges.find((b) => b.id === "zeta")?.known).toBe(false);
  });

  it("collapses duplicate ids to a single badge", () => {
    expect(
      toCapabilityBadges({ capabilities: ["x", "x"], described }).map((b) => b.id),
    ).toEqual(["x"]);
  });
});

describe("hasCapability", () => {
  it("is true only when the id is advertised", () => {
    expect(hasCapability(["scrape", "telemetry"], "scrape")).toBe(true);
    expect(hasCapability(["telemetry"], "scrape")).toBe(false);
    expect(hasCapability([], "scrape")).toBe(false);
  });
});
