import { describe, expect, it } from "bun:test";
import {
  LEGACY_HOME_PAGE_VIEW_ID,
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

  it("appends the deprecated home page filler last", () => {
    const views = orderHomeViews({
      views: [dashboard, triage],
      legacyExtensionId: "legacy.home",
    });
    expect(views.map((v) => v.id)).toEqual([
      "triage",
      "dashboard",
      LEGACY_HOME_PAGE_VIEW_ID,
    ]);
    expect(views[2].title).toBe("Home page");
  });

  it("offers the legacy filler alone when it is the only home", () => {
    const views = orderHomeViews({ views: [], legacyExtensionId: "legacy" });
    expect(views.map((v) => v.extensionId)).toEqual(["legacy"]);
  });
});

describe("selectHomeView", () => {
  const views = orderHomeViews({ views: [triage, dashboard] });

  it("prefers the URL's view", () => {
    expect(
      selectHomeView({ views, requested: "dashboard", stored: "triage" })?.id,
    ).toBe("dashboard");
  });

  it("falls back to the stored choice, then the first view", () => {
    expect(selectHomeView({ views, stored: "dashboard" })?.id).toBe(
      "dashboard",
    );
    expect(selectHomeView({ views })?.id).toBe("triage");
  });

  it("ignores ids that are not installed", () => {
    expect(
      selectHomeView({ views, requested: "gone", stored: "also-gone" })?.id,
    ).toBe("triage");
  });

  it("returns undefined without views", () => {
    expect(selectHomeView({ views: [] })).toBeUndefined();
  });
});
