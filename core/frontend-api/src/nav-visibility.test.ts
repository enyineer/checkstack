import { describe, expect, test } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import { isNavEntryVisible } from "./nav-visibility";

const sloRead = defineAccessRule({ pluginId: "slo" }, { resource: "slo", level: "read", description: "View SLOs" });

describe("isNavEntryVisible for guests", () => {
  test("hides an ungated entry (e.g. Appearance, Change password) from guests", () => {
    expect(
      isNavEntryVisible({ nav: {}, accessRules: [], isAuthenticated: false }),
    ).toBe(false);
  });

  test("keeps an ungated entry for signed-in users", () => {
    expect(
      isNavEntryVisible({ nav: {}, accessRules: [], isAuthenticated: true }),
    ).toBe(true);
  });

  test("hides a gated entry while the Anonymous role lacks the rule", () => {
    expect(
      isNavEntryVisible({
        nav: { accessRule: sloRead },
        accessRules: ["statuspage.published.read"],
        isAuthenticated: false,
      }),
    ).toBe(false);
  });

  test("shows a gated entry once the Anonymous role holds the rule", () => {
    expect(
      isNavEntryVisible({
        nav: { accessRule: sloRead },
        accessRules: ["slo.slo.read"],
        isAuthenticated: false,
      }),
    ).toBe(true);
  });

  test("lets an isVisible predicate decide for guests", () => {
    expect(
      isNavEntryVisible({
        nav: { isVisible: ({ isAuthenticated }) => !isAuthenticated },
        accessRules: [],
        isAuthenticated: false,
      }),
    ).toBe(true);
  });
});
