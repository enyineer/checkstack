import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import { triageAccess } from "@checkstack/triage-common";
import {
  allowedHomeViews,
  orderHomeViews,
  selectHomeView,
} from "./home-view.logic";

const triage = {
  extensionId: "triage.home",
  id: "triage",
  title: "Triage",
  order: 0,
};
const dashboard = {
  extensionId: "dashboards.home",
  id: "dashboard",
  title: "Dashboard",
  order: 10,
};

describe("orderHomeViews", () => {
  it("sorts by order, then id", () => {
    const views = orderHomeViews({
      views: [
        dashboard,
        { ...triage, order: undefined },
        { ...dashboard, id: "b", extensionId: "b" },
      ],
    });
    expect(views.map((v) => v.id)).toEqual(["triage", "b", "dashboard"]);
  });

  it("keeps the first registration of a duplicate id", () => {
    const views = orderHomeViews({
      views: [triage, { ...triage, extensionId: "other", title: "Other" }],
    });
    expect(views).toHaveLength(1);
    expect(views[0].extensionId).toBe("triage.home");
  });
});

describe("selectHomeView", () => {
  const views = orderHomeViews({ views: [triage, dashboard] });

  it("prefers the URL's view", () => {
    expect(
      selectHomeView({ views, requested: "dashboard", saved: "triage" })?.id,
    ).toBe("dashboard");
  });

  it("falls back to the stored choice, then the first view", () => {
    expect(selectHomeView({ views, saved: "dashboard" })?.id).toBe(
      "dashboard",
    );
    expect(selectHomeView({ views })?.id).toBe("triage");
  });

  it("ignores ids that are not installed", () => {
    expect(
      selectHomeView({ views, requested: "gone", saved: "also-gone" })?.id,
    ).toBe("triage");
  });

  it("returns undefined without views", () => {
    expect(selectHomeView({ views: [] })).toBeUndefined();
  });
});

describe("allowedHomeViews", () => {
  const issuesRule = defineAccessRule({ pluginId: "triage" }, { resource: "issues", level: "read", description: "View triage issues" });
  const views = orderHomeViews({
    views: [{ ...triage, accessRule: issuesRule }, dashboard],
  });

  it("leaves out a view an anonymous visitor lacks the rule for, so Home falls back to the next one", () => {
    const allowed = allowedHomeViews({ views, grantedRules: [] });
    expect(allowed.map((v) => v.id)).toEqual(["dashboard"]);
    expect(selectHomeView({ views: allowed })?.id).toBe("dashboard");
  });

  it("ignores a saved or requested view the visitor may not see", () => {
    const allowed = allowedHomeViews({ views, grantedRules: [] });
    expect(
      selectHomeView({ views: allowed, requested: "triage", saved: "triage" })?.id,
    ).toBe("dashboard");
  });

  it("keeps the view for a visitor holding its rule (or its manage rule, or *)", () => {
    for (const grantedRules of [
      ["triage.issues.read"],
      ["triage.issues.manage"],
      ["*"],
    ]) {
      const allowed = allowedHomeViews({ views, grantedRules });
      expect(allowed.map((v) => v.id)).toEqual(["triage", "dashboard"]);
    }
  });

  it("does not accept another plugin's identically named rule", () => {
    const allowed = allowedHomeViews({
      views,
      grantedRules: ["other.issues.read"],
    });
    expect(allowed.map((v) => v.id)).toEqual(["dashboard"]);
  });
});

describe("guest Home: triage view for an Anonymous role holding View issues", () => {
  const views = orderHomeViews({
    views: [{ ...triage, accessRule: triageAccess.issues }, dashboard],
  });

  it("selects the triage view for a guest who may View issues", () => {
    const allowed = allowedHomeViews({
      views,
      grantedRules: ["triage.issues.read"],
    });
    expect(selectHomeView({ views: allowed })?.id).toBe("triage");
  });

  it("keeps a guest without it on the dashboard view (the sign-in card)", () => {
    const allowed = allowedHomeViews({
      views,
      grantedRules: ["catalog.system.read"],
    });
    expect(selectHomeView({ views: allowed, requested: "triage" })?.id).toBe(
      "dashboard",
    );
  });
});
