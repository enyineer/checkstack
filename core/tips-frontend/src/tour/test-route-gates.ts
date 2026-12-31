import { definePluginMetadata, type Gate, testPluginMetadata } from "@checkstack/common";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { chapterRoutes, type TourChapterDef } from "@checkstack/tips-common";
import { publishVerdict, routeVerdictKey } from "./verdict-store";

/**
 * Test support: register every route the given chapters cover or open, each
 * with `gate` (or the per-route gate from `gates`), the way the owning plugins
 * register them at runtime. The tour hides a chapter whose routes all fail
 * their gate, so tour tests need the routes to exist.
 */
export function registerChapterRoutes({
  chapters,
  gate = { signedIn: true },
  gates = {},
}: {
  chapters: readonly TourChapterDef[];
  gate?: Gate;
  /** Per route id, a gate that replaces `gate`. */
  gates?: Readonly<Record<string, Gate>>;
}): void {
  hostPluginRegistry.reset();
  const byPlugin = new Map<string, Map<string, TourChapterDef["covers"][number]>>();
  for (const chapter of chapters) {
    for (const route of chapterRoutes({ chapter })) {
      const routes = byPlugin.get(route.pluginId) ?? new Map();
      routes.set(route.id, route);
      byPlugin.set(route.pluginId, routes);
    }
  }
  for (const [pluginId, routes] of byPlugin) {
    hostPluginRegistry.register({
      metadata: definePluginMetadata(testPluginMetadata({ pluginId })),
      routes: [...routes.values()].map((route) => ({
        route,
        gate: gates[route.id] ?? gate,
        element: null,
      })),
    });
  }
}

/**
 * Test support for components that read the verdict store without mounting
 * the probes: mark every route of the chapters reachable.
 */
export function allowChapterRoutes({
  chapters,
}: {
  chapters: readonly TourChapterDef[];
}): void {
  for (const chapter of chapters) {
    for (const route of chapterRoutes({ chapter })) {
      publishVerdict({
        key: routeVerdictKey({ routeId: route.id }),
        verdict: { loading: false, allowed: true },
      });
    }
  }
}
