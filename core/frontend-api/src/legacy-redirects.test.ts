import { describe, expect, it } from "bun:test";
import { buildRedirectRules, resolveRedirect, withRedirectHash } from "./legacy-redirects";

const rules = buildRedirectRules({
  routes: [
    {
      id: "catalog.home",
      pluginId: "catalog",
      path: "/systems",
      legacy: ["/catalog"],
    },
    {
      id: "catalog.systemDetail",
      pluginId: "catalog",
      path: "/systems/:systemId",
      legacy: ["/catalog/system/:systemId"],
    },
    {
      id: "statuspage.builder",
      pluginId: "statuspage",
      path: "/status-pages/:id",
      legacy: ["/statuspage/:id"],
    },
    {
      id: "auth.settings",
      pluginId: "auth",
      path: "/settings/access",
      legacy: ["/auth/settings"],
    },
  ],
  pluginRedirects: [
    {
      pluginId: "auth",
      redirect: {
        from: "/auth/settings",
        to: ({ search }) =>
          `/settings/access/${search.get("tab") ?? "users"}`,
      },
    },
  ],
});

const canonicalPaths = ["/statuspage/view/:slug", "/systems/:systemId"];

describe("resolveRedirect", () => {
  it("fills params into the canonical path", () => {
    expect(
      resolveRedirect({ pathname: "/catalog/system/abc", rules, canonicalPaths }),
    ).toBe("/systems/abc");
  });

  it("preserves the query string and hash", () => {
    expect(
      resolveRedirect({
        pathname: "/catalog/",
        search: "?q=api&env=prod",
        hash: "#top",
        rules,
      }),
    ).toBe("/systems?q=api&env=prod#top");
  });

  it("lets a function redirect win over a plain legacy rule", () => {
    expect(
      resolveRedirect({ pathname: "/auth/settings", search: "?tab=roles", rules }),
    ).toBe("/settings/access/roles");
  });

  it("never redirects a path a canonical route owns", () => {
    expect(
      resolveRedirect({
        pathname: "/statuspage/view/acme",
        rules,
        canonicalPaths,
      }),
    ).toBeUndefined();
    expect(
      resolveRedirect({ pathname: "/statuspage/abc", rules, canonicalPaths }),
    ).toBe("/status-pages/abc");
  });

  it("keeps a param that needs encoding intact", () => {
    // A decoded slash or question mark in the new path would open another page.
    for (const id of ["a%2Fb", "a%3Fb", "a%20b", "50%25"]) {
      expect(resolveRedirect({ pathname: `/catalog/system/${id}`, rules })).toBe(
        `/systems/${id}`,
      );
    }
  });

  it("returns undefined when nothing matches", () => {
    expect(resolveRedirect({ pathname: "/other", rules })).toBeUndefined();
  });
});

describe("withRedirectHash", () => {
  it("never leaves two hashes: the old address's own hash wins", () => {
    expect(withRedirectHash({ target: "/a#card", hash: "" })).toBe("/a#card");
    expect(withRedirectHash({ target: "/a#card", hash: "#" })).toBe("/a#card");
    expect(withRedirectHash({ target: "/a#card", hash: "#field-x" })).toBe("/a#field-x");
    expect(withRedirectHash({ target: "/a?q=1", hash: "#x" })).toBe("/a?q=1#x");
  });
});
