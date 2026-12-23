import { describe, expect, it } from "bun:test";
import { IA_SETTINGS, IaNodes, createRoutes } from "@checkstack/common";
import { IA_LEVEL1 } from "@checkstack/common/host";
import { resolveAppRoute } from "./plugin-registry";

/**
 * The one-line descriptions of the IA hubs (the subtitle under an area's
 * landing title and the line on its cards). A hub without one makes its title
 * jump a line against every other page.
 */
describe("IA hub descriptions", () => {
  it("the Monitors, Explore and Settings landings each carry a one-sentence description", () => {
    for (const node of [
      ...IA_LEVEL1.filter((entry) => entry.id === IaNodes.monitors || entry.id === IaNodes.explore),
      IA_SETTINGS,
    ]) {
      expect(node.description).toBeDefined();
      expect(node.description).toMatch(/^[A-Z].*\.$/);
      expect(node.description).not.toContain(" - ");
      expect(node.description?.length).toBeLessThanOrEqual(100);
    }
  });

  it("a listed page's description reaches its landing card", () => {
    const routes = createRoutes({
      plugin: { pluginId: "demo" },
      mount: "/explore",
      routes: {
        overview: {
          path: "/",
          ia: {
            parent: IaNodes.explore,
            label: "Demo",
            icon: "Boxes",
            description: "What the demo page is for.",
          },
        },
      },
    });
    const resolved = resolveAppRoute({ route: routes.routes.overview, load: async () => ({ default: () => null }) } as never);
    expect(resolved.nav?.description).toBe("What the demo page is for.");
  });
});
