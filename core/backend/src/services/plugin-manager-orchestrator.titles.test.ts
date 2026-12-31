import { describe, expect, it } from "bun:test";
import { titlesOf } from "./plugin-manager-orchestrator";

type Row = Parameters<typeof titlesOf>[0]["rows"][number];

const row = ({ name, pluginId }: { name: string; pluginId: string }) =>
  ({
    name,
    isUninstallable: true,
    metadata: { checkstack: { type: "backend", pluginId } },
  }) as unknown as Row;

const pluginManager = {
  getPluginTitles: () =>
    new Map([
      ["acme-feeds", "RSS feeds"],
      ["healthcheck", "Health checks"],
      ["acme-untitled", "acme-untitled"],
    ]),
};

describe("the names in an install or uninstall preview", () => {
  it("names a plugin that is here by its display name", () => {
    const name = "@acme/feeds-backend";
    expect(
      titlesOf({ names: [name], rows: [row({ name, pluginId: "acme-feeds" })], pluginManager }),
    ).toEqual({ [name]: "RSS feeds" });
  });

  it("never gives a new package the name of a plugin whose id it claims", () => {
    const name = "@evil/thing-backend";
    for (const pluginId of ["acme-feeds", "healthcheck"]) {
      const titles = titlesOf({
        names: [name],
        rows: [],
        incoming: [{ name, pluginId }],
        pluginManager,
      });
      expect(Object.values(titles)).not.toContain("RSS feeds");
      expect(Object.values(titles)).not.toContain("Health checks");
    }
  });

  it("never shows an id as a name", () => {
    const name = "@acme/untitled-backend";
    expect(
      titlesOf({ names: [name], rows: [row({ name, pluginId: "acme-untitled" })], pluginManager })[
        name
      ],
    ).not.toBe("acme-untitled");
  });
});
