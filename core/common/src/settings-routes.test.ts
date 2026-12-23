import { describe, expect, it } from "bun:test";
import { defineSettingsPage } from "./settings";
import { settingsRoutes } from "./settings-routes";
import { defineResource } from "./access-utils";
import type { SettingsSectionDescriptor } from "./settings";

const access = defineResource({
  plugin: { pluginId: "x" },
  id: "thing",
  label: "Thing",
  labelPlural: "Things",
  levels: { read: { description: "read" }, manage: { description: "manage" } },
}).rules;
const section: SettingsSectionDescriptor = {
  id: "providers",
  label: "Providers",
  gate: { anyRule: [access.read] },
};

describe("settingsRoutes sub-route parents", () => {
  it("places a sub-route below the page by default and below a named sibling when it declares one", () => {
    const page = defineSettingsPage({
      pluginId: "x",
      id: "things",
      group: "organization",
      label: "Things",
      description: "Things.",
      icon: "Box",
      sections: [section],
      subRoutes: [
        { path: "/provider/:providerId", label: "Connections", key: "connections" },
        {
          path: "/provider/:providerId/new",
          label: "New connection",
          key: "connectionCreate",
          parent: "connections",
        },
      ],
    });
    const set = settingsRoutes(page);
    const list = set.subRoutes["/provider/:providerId"];
    const create = set.subRoutes["/provider/:providerId/new"];
    expect(list?.ia).toMatchObject({ parentRoute: set.page.id });
    expect(create?.ia).toMatchObject({ parentRoute: "x.connections" });
    expect(create?.path).toBe("/things/provider/:providerId/new");
  });

  it("rejects a parent that is not a sub-route declared before it", () => {
    expect(() =>
      defineSettingsPage({
        pluginId: "x",
        id: "things",
        group: "organization",
        label: "Things",
        description: "Things.",
        icon: "Box",
        sections: [section],
        subRoutes: [{ path: "/new", label: "New", key: "create", parent: "list" }],
      }),
    ).toThrow(/parent "list"/);
  });
});
