import { describe, expect, it } from "bun:test";
import { selectAccessRulesToRemove } from "./plugin-access-rule-cleanup";

const rules = [
  { id: "widget.widget.read" },
  { id: "widget.widget.manage" },
  { id: "widgets.other.read" },
  { id: "catalog.system.read" },
  { id: "@acme/widget-backend.widget.read" },
];

describe("selectAccessRulesToRemove", () => {
  it("removes exactly the rules prefixed by the metadata plugin id", () => {
    expect(
      selectAccessRulesToRemove({
        accessRules: rules,
        metadataPluginId: "widget",
      }).map((rule) => rule.id),
    ).toEqual(["widget.widget.read", "widget.widget.manage"]);
  });

  it("does not match a longer plugin id sharing the prefix", () => {
    expect(
      selectAccessRulesToRemove({
        accessRules: rules,
        metadataPluginId: "widgets",
      }).map((rule) => rule.id),
    ).toEqual(["widgets.other.read"]);
  });

  it("removes nothing for a package without a backend plugin", () => {
    expect(
      selectAccessRulesToRemove({
        accessRules: rules,
        metadataPluginId: undefined,
      }),
    ).toEqual([]);
  });
});
