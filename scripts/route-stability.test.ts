/**
 * Route-id stability across the Gate / settings-synthesis refactor.
 *
 * Route ids are PERSISTED (findability counters, starred pages naming a route
 * id), paths and legacy paths are public URLs, and tour anchors name nav
 * entries. `scripts/fixtures/route-baseline.json` is the never-break record of
 * every route (first generated at 53b0d8af7). This test fails when the tree
 * differs: a missing or renamed id, a changed path, a lost legacy path, a
 * different chrome or a listed entry that is no longer listed (or vice versa).
 * A NEW route is added to the baseline in the same change that adds it, so the
 * record always holds every route. A route whose page moved into another one
 * goes to `retired`: its id is never used again, and its address still leads
 * to a live page.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { isNodePlacement } from "../core/common/src/ia.ts";
import {
  matchRouteId,
  resolvePluginRoutes,
  resolveRedirect,
  type AppRoute,
} from "../core/frontend-api/src/index.ts";
import { buildRedirectRules } from "../core/frontend-api/src/legacy-redirects.ts";
import { resolveAppRoute } from "../core/frontend-api/src/plugin-registry.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

const BaselineSchema = z.object({
  source: z.string(),
  routes: z.array(
    z.object({
      id: z.string(),
      path: z.string(),
      legacy: z.array(z.string()),
      chrome: z.enum(["app", "minimal", "none"]),
      listed: z.boolean(),
    }),
  ),
  retired: z.array(z.object({ id: z.string(), path: z.string() })),
});

const baseline = BaselineSchema.parse(
  await Bun.file(new URL("./fixtures/route-baseline.json", import.meta.url)).json(),
);

const { plugins, errors } = await loadFrontendPlugins();
const current = new Map<string, AppRoute>();
for (const plugin of plugins) {
  for (const route of resolvePluginRoutes({ plugin, plugins })) {
    const app = resolveAppRoute(route);
    current.set(app.id, app);
  }
}

describe("route id stability", () => {
  it("loads every frontend plugin", () => {
    expect(errors).toEqual([]);
  });

  it.each(baseline.routes.map((route) => [route.id, route] as const))(
    "%s keeps its id, path, legacy paths, chrome and listing",
    (_id, expected) => {
      const route = current.get(expected.id);
      expect(route).toBeDefined();
      if (route === undefined) return;
      expect(route.fullPath).toBe(expected.path);
      expect([...(route.legacy ?? [])].toSorted()).toEqual(
        [...expected.legacy].toSorted(),
      );
      expect(route.chrome).toBe(expected.chrome);
      expect(isNodePlacement(route.ia) && route.ia.listed !== false).toBe(
        expected.listed,
      );
    },
  );

  it("records every route in the baseline", () => {
    const known = new Set(baseline.routes.map((route) => route.id));
    const added = [...current.keys()]
      .filter((id) => !known.has(id))
      .toSorted();
    expect(added).toEqual([]);
  });

  it.each(baseline.retired.map((route) => [route.id, route.path] as const))(
    "retired %s is not used again and its address leads to a live page",
    (id, path) => {
      expect(current.has(id)).toBe(false);
      const routes = [...current.values()].map((route) => ({
        id: route.id,
        pluginId: route.pluginId,
        path: route.fullPath,
        legacy: route.legacy,
      }));
      const target = resolveRedirect({
        pathname: path.replaceAll(/:[^/]+/g, "x1"),
        rules: buildRedirectRules({
          routes,
          pluginRedirects: plugins.flatMap((plugin) =>
            (plugin.redirects ?? []).map((redirect) => ({
              pluginId: plugin.metadata.pluginId,
              redirect,
            })),
          ),
        }),
      });
      expect(target).toBeDefined();
      expect(
        matchRouteId({ pathname: target?.split(/[?#]/)[0] ?? "", routes }),
      ).toBeDefined();
    },
  );
});
