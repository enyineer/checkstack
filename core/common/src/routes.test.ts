import { describe, expect, it } from "bun:test";
import {
  createRoutes,
  fillRoutePath,
  joinRoutePath,
  mergeRoutes,
  resolveRoute,
  routeFullPath,
} from "./routes";
import { IaNodes, isReservedMountPath, mountViolation, type IaPlacementSpec } from "./ia";

const OPEN = { exempt: "public", reason: "test" } as const;
const TOP = {
  parent: IaNodes.systems,
  label: "Things",
  icon: "Boxes",
} as const;

describe("createRoutes", () => {
  it("mounts at /<pluginId> by default and extracts params", () => {
    const routes = createRoutes({
      plugin: { pluginId: "myplugin" },
      routes: {
        list: { path: "/", ia: TOP },
        detail: {
          path: "/items/:itemId",
          ia: { parentRoute: "list", label: "Item" },
        },
      },
    });
    expect(routes.routes.list.id).toBe("myplugin.list");
    expect(routes.routes.list.path).toBe("/");
    expect(routes.routes.list.fullPath).toBe("/myplugin");
    expect(routes.routes.detail.params).toEqual(["itemId"]);
    expect(routes.routes.detail.fullPath).toBe("/myplugin/items/:itemId");
  });

  it("resolves a local parentRoute key to the route id and keeps legacy paths", () => {
    const routes = createRoutes({
      plugin: { pluginId: "incident" },
      mount: "/incidents",
      routes: {
        overview: {
          path: "/",
          ia: { parent: IaNodes.incidents, label: "Incidents", icon: "CircleExclamationPoint" },
          legacy: ["/incident"],
        },
        detail: {
          path: "/:incidentId",
          ia: { parentRoute: "overview", label: "Incident" },
          legacy: ["/incident/:incidentId"],
        },
      },
    });
    expect(routes.routes.overview.fullPath).toBe("/incidents");
    expect(routes.routes.overview.ia).toEqual({
      parent: "incidents",
      label: "Incidents",
      icon: "CircleExclamationPoint",
    });
    expect(routes.routes.detail.ia).toEqual({
      parentRoute: "incident.overview",
      label: "Incident",
    });
    expect(routes.routes.detail.legacy).toEqual(["/incident/:incidentId"]);
    expect(routes.routes.detail.id).toBe("incident.detail");
  });

  it("takes another route object as parentRoute (another call or plugin)", () => {
    const catalog = createRoutes({
      plugin: { pluginId: "catalog" },
      mount: "/systems",
      routes: { systemDetail: { path: "/:systemId", ia: TOP } },
    });
    const incidents = createRoutes({
      plugin: { pluginId: "incident" },
      mount: "/systems",
      routes: {
        forSystem: {
          path: "/:systemId/incidents",
          ia: { parentRoute: catalog.routes.systemDetail, label: "Incidents" },
        },
      },
    });
    expect(incidents.routes.forSystem.ia).toEqual({
      parentRoute: "catalog.systemDetail",
      label: "Incidents",
    });
  });

  it("rejects, at run time too, a local parentRoute that is not a route of the call", () => {
    const spec = {
      detail: {
        path: "/:id",
        ia: { parentRoute: "missing", label: "X" },
      },
    } as unknown as Record<string, { path: string; ia: IaPlacementSpec }>;
    expect(() => createRoutes({
      plugin: { pluginId: "myplugin" },
      routes: spec as never,
    })).toThrow(
      /parent route "missing"/,
    );
  });

  it("rejects a mount outside the default and the reserved nouns", () => {
    expect(() =>
      createRoutes({
        plugin: { pluginId: "thirdparty" },
        // @ts-expect-error only /<pluginId> or a reserved noun is allowed
        mount: "/elsewhere",
        routes: { list: { path: "/", ia: OPEN } },
      }),
    ).toThrow(/may not mount/);
  });

  it("lets a plugin co-mount under a reserved noun", () => {
    const routes = createRoutes({
      plugin: { pluginId: "incident" },
      mount: "/systems",
      routes: {
        forSystem: {
          path: "/:systemId/incidents",
          ia: OPEN,
        },
      },
    });
    expect(routes.routes.forSystem.fullPath).toBe("/systems/:systemId/incidents");
  });

  it("rejects a legacy path missing a canonical param", () => {
    expect(() =>
      createRoutes({
        plugin: { pluginId: "myplugin" },
        routes: {
          detail: { path: "/:itemId", ia: OPEN, legacy: ["/old"] },
        },
      }),
    ).toThrow(/lacks the param/);
  });

  it("rejects a relative legacy path", () => {
    expect(() =>
      createRoutes({
        plugin: { pluginId: "myplugin" },
        routes: {
          list: { path: "/", ia: OPEN, legacy: ["old"] },
        },
      }),
    ).toThrow(/must be absolute/);
  });
});

describe("resolveRoute", () => {
  const routes = createRoutes({
    plugin: { pluginId: "catalog" },
    mount: "/systems",
    routes: {
      home: { path: "/", ia: OPEN },
      systemDetail: { path: "/:systemId", ia: OPEN },
      nested: { path: "/:system/:systemId", ia: OPEN },
    },
  });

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
    const a = createRoutes({
      plugin: { pluginId: "ai" },
      mount: "/assistant",
      routes: { chat: { path: "/", ia: OPEN } },
    });
    const b = createRoutes({
      plugin: { pluginId: "ai" },
      mount: "/automations",
      routes: { skills: { path: "/skills", ia: OPEN } },
    });
    const merged = mergeRoutes(a, b);
    expect(resolveRoute(merged.routes.chat)).toBe("/assistant");
    expect(resolveRoute(merged.routes.skills)).toBe("/automations/skills");
    expect(() => mergeRoutes(a, a)).toThrow(/defined twice/);
    expect(() =>
      mergeRoutes(a, createRoutes({
        plugin: { pluginId: "other" },
        routes: { x: { path: "/x", ia: OPEN } },
      })),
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

  it("rejects malformed mounts", () => {
    expect(mountViolation({ pluginId: "foo", mount: "foo" })).toBeDefined();
    expect(mountViolation({ pluginId: "foo", mount: "/foo/" })).toBeDefined();
  });

  it("accepts a reserved noun for any plugin (the registry decides who may keep it)", () => {
    expect(
      mountViolation({ pluginId: "secrets", mount: "/settings" }),
    ).toBeUndefined();
    expect(isReservedMountPath({ path: "/systems/abc" })).toBe(true);
    expect(isReservedMountPath({ path: "/thirdparty/x" })).toBe(false);
  });
});
