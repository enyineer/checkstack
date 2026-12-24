import { describe, expect, it } from "bun:test";
import { groupPackagesByFeature } from "@checkstack/pluginmanager-common";
import { aboutInfo } from "./about-info";

/**
 * About and Plugins must never show two versions of one plugin. The plugin here
 * has another version in every package, which is what made them differ.
 */
describe("aboutInfo", () => {
  const packages = [
    { name: "@checkstack/ai-frontend", type: "frontend", version: "0.0.0", isUninstallable: false, metadata: {} },
    { name: "@checkstack/ai-backend", type: "backend", version: "0.9.1", isUninstallable: false, metadata: {} },
    {
      name: "@acme/feeds-frontend",
      type: "frontend",
      version: "3.0.0",
      isUninstallable: true,
      metadata: { checkstack: { pluginId: "acme-feeds" } },
    },
    {
      name: "@acme/feeds-backend",
      type: "backend",
      version: "2.1.0",
      isUninstallable: true,
      metadata: { checkstack: { pluginId: "acme-feeds" } },
    },
  ] as const;
  const titles = { ai: "AI assistant", "acme-feeds": "RSS feeds" };
  const about = (list: ReadonlyArray<(typeof packages)[number]>) =>
    aboutInfo({
      packages: list,
      titles: new Map(Object.entries(titles)),
      releaseVersion: "1.0.0",
    }).plugins.toSorted((a, b) => a.title.localeCompare(b.title));

  it("shows the version the Plugins page shows, in any order of the packages", () => {
    const onPlugins = groupPackagesByFeature({ packages, titles, releaseVersion: "1.0.0" })
      .map(({ title, version }) => [title, version])
      .toSorted();
    for (const list of [packages, packages.toReversed()]) {
      expect(about(list).map(({ title, version }) => [title, version])).toEqual(onPlugins);
    }
    expect(onPlugins).toEqual([
      ["AI assistant", "1.0.0"],
      ["RSS feeds", "2.1.0"],
    ]);
  });

  it("says which plugins were installed, and leaves out a version nobody set", () => {
    expect(about([{ ...packages[3], version: "0.0.0" as "2.1.0" }])).toEqual([
      { title: "RSS feeds", installed: true },
    ]);
  });

  it("does not call an id a name", () => {
    const [plugin] = aboutInfo({
      packages: [packages[1]],
      titles: new Map([["ai", "ai"]]),
      releaseVersion: "1.0.0",
    }).plugins;
    expect(plugin?.title).toBe("Ai");
  });
});
