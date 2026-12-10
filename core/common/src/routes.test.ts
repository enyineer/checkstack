import { describe, expect, it } from "bun:test";
import {
  createRoutes,
  fillRoutePath,
  joinRoutePath,
  mergeRoutes,
  resolveRoute,
  routeFullPath,
} from "./routes";
import { IaNodes, mountViolation, type IaPlacementSpec } from "./ia";

const OPEN = { exempt: "public", reason: "test" } as const;
const TOP = {
  parent: IaNodes.systems,
  label: "Things",
  icon: "Boxes",
} as const;

describe("createRoutes", () => {
  it("mounts at /<pluginId> by default and extracts params", () => {
    const routes = createRoutes("myplugin", {
      list: { path: "/", ia: TOP },
      detail: {
        path: "/items/:itemId",
        ia: { parentRoute: "list", label: "Item" },
      },
    });
    expect(routes.routes.list.id).toBe("myplugin.list");
    expect(routes.routes.list.path).toBe("/");
    expect(routes.routes.list.fullPath).toBe("/myplugin");
    expect(routes.routes.detail.params).toEqual(["itemId"]);
    expect(routes.routes.detail.fullPath).toBe("/myplugin/items/:itemId");
  });

  it("resolves a local parentRoute key to the route id and keeps legacy paths", () => {
    const routes = createRoutes(
      "incident",
      {
        overview: {
          path: "/",
          ia: { parent: IaNodes.incidents, label: "Incidents", icon: "CircleAlert" },
          legacy: ["/incident"],
        },
        detail: {
          path: "/:incidentId",
          ia: { parentRoute: "overview", label: "Incident" },
          legacy: ["/incident/:incidentId"],
        },
      },
      { mount: "/incidents" },
    );
    expect(routes.routes.overview.fullPath).toBe("/incidents");
    expect(routes.routes.overview.ia).toEqual({
      parent: "incidents",
      label: "Incidents",
      icon: "CircleAlert",
    });
    expect(routes.routes.detail.ia).toEqual({
      parentRoute: "incident.overview",
      label: "Incident",
    });
    expect(routes.routes.detail.legacy).toEqual(["/incident/:incidentId"]);
    expect(routes.routes.detail.id).toBe("incident.detail");
  });

  it("takes another route object as parentRoute (another call or plugin)", () => {
    const catalog = createRoutes(
      "catalog",
      { systemDetail: { path: "/:systemId", ia: TOP } },
      { mount: "/systems" },
    );
    const health = createRoutes(
      "healthcheck",
      {
        run: {
          path: "/:systemId/health-checks/:configurationId",
          ia: { parentRoute: catalog.routes.systemDetail, label: "Health check" },
        },
      },
      { mount: "/systems" },
    );
    expect(health.routes.run.ia).toEqual({
      parentRoute: "catalog.systemDetail",
      label: "Health check",
    });
  });

  it("rejects, at run time too, a local parentRoute that is not a route of the call", () => {
    const spec = {
      detail: {
        path: "/:id",
        ia: { parentRoute: "missing", label: "X" },
      },
    } as unknown as Record<string, { path: string; ia: IaPlacementSpec }>;
    expect(() => createRoutes("myplugin", spec as never)).toThrow(
      /parent route "missing"/,
    );
  });

  it("rejects a mount outside RESERVED_MOUNTS", () => {
    expect(() =>
      // @ts-expect-error a third-party plugin has no reserved noun
      createRoutes("thirdparty", { list: { path: "/", ia: OPEN } }, { mount: "/systems" }),
    ).toThrow(/reserved noun "\/systems"/);
    expect(() =>
      // @ts-expect-error only /<pluginId> is allowed
      createRoutes("thirdparty", { list: { path: "/", ia: OPEN } }, { mount: "/elsewhere" }),
    ).toThrow(/may not mount/);
  });

  it("allows a core plugin listed for a reserved noun to co-mount under it", () => {
    const routes = createRoutes(
      "healthcheck",
      {
        check: {
          path: "/:systemId/health-checks/:configurationId",
          ia: OPEN,
        },
      },
      { mount: "/systems" },
    );
    expect(routes.routes.check.fullPath).toBe(
      "/systems/:systemId/health-checks/:configurationId",
    );
  });

  it("rejects a legacy path missing a canonical param", () => {
    expect(() =>
      createRoutes("myplugin", {
        detail: { path: "/:itemId", ia: OPEN, legacy: ["/old"] },
      }),
    ).toThrow(/lacks the param/);
  });

  it("rejects a relative legacy path", () => {
    expect(() =>
      createRoutes("myplugin", {
        list: { path: "/", ia: OPEN, legacy: ["old"] },
      }),
    ).toThrow(/must be absolute/);
  });
});

describe("resolveRoute", () => {
  const routes = createRoutes(
    "catalog",
    {
      home: { path: "/", ia: OPEN },
      systemDetail: { path: "/:systemId", ia: OPEN },
      nested: { path: "/:system/:systemId", ia: OPEN },
    },
    { mount: "/systems" },
  );

  it("returns the mounted fullPath", () => {
    expect(resolveRoute(routes.routes.home)).toBe("/systems");
  });

  it("substitutes params as whole segments", () => {
    expect(resolveRoute(routes.routes.systemDetail, { systemId: "abc" })).toBe(
      "/systems/abc",
    );
    expect(
      resolveRoute(routes.routes.nested, { system: "a", systemId: "b" }),
    ).toBe("/systems/a/b");
  });

  it("falls back to /<pluginId><path> for hand-built definitions", () => {
    expect(routeFullPath({ pluginId: "x", path: "/a/" })).toBe("/x/a");
  });
});

describe("helpers", () => {
  it("joinRoutePath normalises slashes", () => {
    expect(joinRoutePath({ mount: "/a", path: "" })).toBe("/a");
    expect(joinRoutePath({ mount: "/a", path: "/" })).toBe("/a");
    expect(joinRoutePath({ mount: "/a", path: "b" })).toBe("/a/b");
    expect(joinRoutePath({ mount: "/a", path: "/b/" })).toBe("/a/b");
    expect(joinRoutePath({ mount: "/", path: "/" })).toBe("/");
  });

  it("fillRoutePath leaves unknown params in place", () => {
    expect(fillRoutePath({ path: "/a/:x/:y", params: { x: "1" } })).toBe(
      "/a/1/:y",
    );
  });

  it("mergeRoutes combines two mounts of one plugin", () => {
    const a = createRoutes(
      "ai",
      { chat: { path: "/", ia: OPEN } },
      { mount: "/assistant" },
    );
    const b = createRoutes(
      "ai",
      { skills: { path: "/skills", ia: OPEN } },
      { mount: "/automations" },
    );
    const merged = mergeRoutes(a, b);
    expect(resolveRoute(merged.routes.chat)).toBe("/assistant");
    expect(resolveRoute(merged.routes.skills)).toBe("/automations/skills");
    expect(() => mergeRoutes(a, a)).toThrow(/defined twice/);
    expect(() =>
      mergeRoutes(a, createRoutes("other", { x: { path: "/x", ia: OPEN } })),
    ).toThrow(/cannot merge/);
  });
});

describe("mountViolation", () => {
  it("accepts the default mount and paths under it", () => {
    expect(mountViolation({ pluginId: "foo", mount: "/foo" })).toBeUndefined();
    expect(
      mountViolation({ pluginId: "foo", mount: "/foo/bar" }),
    ).toBeUndefined();
  });

  it("rejects a plugin whose id equals a reserved noun it is not listed for", () => {
    expect(
      mountViolation({ pluginId: "systems", mount: "/systems" }),
    ).toBeDefined();
  });

  it("rejects malformed mounts", () => {
    expect(mountViolation({ pluginId: "foo", mount: "foo" })).toBeDefined();
    expect(mountViolation({ pluginId: "foo", mount: "/foo/" })).toBeDefined();
  });

  it("accepts settings pages for listed plugins only", () => {
    expect(
      mountViolation({ pluginId: "secrets", mount: "/settings" }),
    ).toBeUndefined();
    expect(
      mountViolation({ pluginId: "slo", mount: "/settings" }),
    ).toBeDefined();
  });
});
