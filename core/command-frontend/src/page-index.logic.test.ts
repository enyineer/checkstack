import { describe, expect, it } from "bun:test";
import { defineMessages } from "@checkstack/common";
import {
  buildPageIndex,
  cleanContext,
  searchPageIndex,
  sectionRoute,
  type IndexableRoute,
} from "./page-index.logic";

const routes: IndexableRoute[] = [
  {
    id: "auth.settings",
    path: "/settings/access",
    ia: {
      parent: "settings.organization",
      label: "Users and access",
      keywords: ["roles", "SSO"],
      sections: [{ id: "roles", label: "Roles" }],
    },
  },
  {
    id: "catalog.config",
    path: "/systems/config",
    ia: { parentRoute: "catalog.home", label: "Manage systems" },
  },
  {
    id: "catalog.systemDetail",
    path: "/systems/:systemId",
    ia: { parentRoute: "catalog.home", label: "System" },
  },
  {
    id: "about.page",
    path: "/settings/about",
    ia: { parent: "settings", label: "About", listed: false },
  },
  {
    id: "status.public",
    path: "/status/x",
    ia: { exempt: "public", reason: "public" },
  },
  {
    id: "secret.page",
    path: "/settings/secrets",
    ia: { parent: "settings.platform", label: "Secrets" },
  },
];

const index = buildPageIndex({
  routes,
  isVisible: (route) => route.id !== "secret.page",
  contextOf: (route) =>
    route.id === "auth.settings" ? "Settings > Organization" : undefined,
});

describe("buildPageIndex", () => {
  it("indexes listed and param-less pages plus sections, honoring access", () => {
    expect(index.map((entry) => entry.id)).toEqual([
      "page:auth.settings",
      "page:auth.settings#roles",
      "page:catalog.config",
    ]);
    expect(index[1].route).toBe("/settings/access/roles");
  });
});

describe("searchPageIndex", () => {
  it("matches titles, keywords and context", () => {
    expect(
      searchPageIndex({ entries: index, query: "sso" }).map((r) => r.id),
    ).toEqual(["page:auth.settings"]);
    expect(
      searchPageIndex({ entries: index, query: "organization users" }).map(
        (r) => r.title,
      ),
    ).toEqual(["Users and access"]);
  });

  it("ranks a title prefix match first", () => {
    const results = searchPageIndex({ entries: index, query: "roles" });
    expect(results[0].title).toBe("Roles");
    expect(results[0].category).toBe("Pages");
  });

  it("returns nothing for an empty query", () => {
    expect(searchPageIndex({ entries: index, query: "  " })).toEqual([]);
  });
});

describe("sectionRoute", () => {
  it("uses a path segment on settings pages and ?tab= elsewhere", () => {
    expect(sectionRoute({ path: "/settings/access", sectionId: "roles" })).toBe(
      "/settings/access/roles",
    );
    expect(sectionRoute({ path: "/systems/config", sectionId: "a b" })).toBe(
      "/systems/config?tab=a%20b",
    );
  });
});

describe("page index with message refs", () => {
  const messages = defineMessages({
    plugin: { pluginId: "demo" },
    messages: { page: "Findability", section: "Collection" },
  });
  const refIndex = buildPageIndex({
    routes: [
      {
        id: "demo.page",
        path: "/settings/findability",
        ia: {
          parent: "settings.platform",
          label: messages.page,
          keywords: ["telemetry"],
          sections: [{ id: "collection", label: messages.section }],
        },
      },
    ],
    isVisible: () => true,
    contextOf: () => "Settings > Platform",
  });

  it("indexes the English default, never an object", () => {
    expect(refIndex.map((entry) => entry.title)).toEqual([
      "Findability",
      "Collection",
    ]);
    expect(refIndex.every((entry) => !entry.haystack.includes("[object"))).toBe(
      true,
    );
  });

  it("finds a page by the default of its message ref", () => {
    const results = searchPageIndex({ entries: refIndex, query: "findab" });
    expect(results[0]?.title).toBe("Findability");
    expect(
      searchPageIndex({ entries: refIndex, query: "collection" })[0]?.route,
    ).toBe("/settings/findability/collection");
  });
});

describe("cleanContext", () => {
  it("collapses repeats and drops a context that only repeats the title", () => {
    expect(cleanContext({ context: "Systems > Systems", title: "New system" })).toBe("Systems");
    expect(cleanContext({ context: "Systems", title: "Systems" })).toBeUndefined();
    expect(cleanContext({ context: undefined, title: "X" })).toBeUndefined();
  });
});
