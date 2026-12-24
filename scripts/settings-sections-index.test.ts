/**
 * Settings page routes carry their sections in `ia.sections` (own sections
 * from the descriptor plus sections other plugins contribute to the page).
 * The command palette and settings search index them, and the docs location
 * check resolves "Settings > ... > <section>" against them.
 */
import { describe, expect, it } from "bun:test";
import {
  resolveAllPluginRoutes,
} from "../core/frontend-api/src/resolve-plugin-routes.ts";
import { resolveText } from "../core/common/src/text.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

async function sectionLabelsByPath(): Promise<Map<string, string[]>> {
  const { plugins } = await loadFrontendPlugins();
  const byPath = new Map<string, string[]>();
  for (const routes of resolveAllPluginRoutes({ plugins }).values()) {
    for (const { route } of routes) {
      const ia = route.ia;
      if (ia === undefined || !("parent" in ia)) continue;
      const labels = (ia.sections ?? []).map((section) =>
        resolveText(section.label),
      );
      if (labels.length > 0) byPath.set(route.fullPath, labels);
    }
  }
  return byPath;
}

describe("settings page sections are indexed", () => {
  it("lists a page's own sections", async () => {
    const byPath = await sectionLabelsByPath();
    expect(byPath.get("/settings/access")).toEqual(
      expect.arrayContaining(["Users", "Roles", "Guest access", "Access checker"]),
    );
    expect(byPath.get("/settings/sign-in")).toEqual(
      expect.arrayContaining(["Sign-in strategies", "MCP server"]),
    );
  });

  it("lists sections other plugins contribute", async () => {
    const byPath = await sectionLabelsByPath();
    expect(byPath.get("/settings/telemetry")).toEqual(
      expect.arrayContaining(["Log streams", "Metric streams"]),
    );
    expect(byPath.get("/settings/developer")).toEqual(
      expect.arrayContaining(["GitOps file reference"]),
    );
  });
});
