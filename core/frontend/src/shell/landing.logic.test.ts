import { describe, expect, it } from "bun:test";
import { IaNodes } from "@checkstack/common";
import { IA_SETTINGS_SECTIONS } from "@checkstack/common/host";
import { landingCards } from "./landing.logic";

const route = (group: string, label: string, order = 0) => ({
  path: `/${label.toLowerCase()}`,
  nav: { group, label, order },
});

describe("landingCards", () => {
  it("lists a node's children in order", () => {
    const sections = landingCards({
      node: IaNodes.monitors,
      routes: [
        route(IaNodes.monitors, "Logs", 2),
        route(IaNodes.monitors, "Health checks", 1),
        route(IaNodes.explore, "Signals"),
      ],
      settingsSections: IA_SETTINGS_SECTIONS,
    });
    expect(sections).toHaveLength(1);
    expect(sections[0].routes.map((r) => r.nav.label)).toEqual([
      "Health checks",
      "Logs",
    ]);
  });

  it("returns nothing when no child is visible", () => {
    expect(
      landingCards({
        node: IaNodes.explore,
        routes: [route(IaNodes.monitors, "Logs")],
        settingsSections: IA_SETTINGS_SECTIONS,
      }),
    ).toEqual([]);
  });

  it("groups settings by section and skips empty sections", () => {
    const sections = landingCards({
      node: IaNodes.settings,
      routes: [
        route(IaNodes.settingsPlatform, "Queue"),
        route(IaNodes.settingsPersonal, "Profile"),
      ],
      settingsSections: IA_SETTINGS_SECTIONS,
    });
    expect(sections.map((s) => s.label)).toEqual(["Personal", "Platform"]);
  });
});
