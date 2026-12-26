#!/usr/bin/env bun
/**
 * Route inventory for the visual QA capture (`core/screenshots`, SHOTS_SET=qa).
 *
 * Imports every frontend plugin the way the shell does, registers them in a
 * PluginRegistry and prints every route the app would render, as JSON:
 *   { routes: [{ id, path, pluginId, chrome }], shell: [...], redirects: [...] }
 * The QA coverage report matches this list against the captured routes, and a
 * route with no shot fails the QA set. Nothing here is hand-maintained.
 *
 * Run: `bun run scripts/qa-route-inventory.ts [--out file.json]`.
 */
import { writeFile } from "node:fs/promises";
import { IA_SETTINGS, buildSettingsRegistry } from "../core/common/src/index.ts";
import { SystemTabIds } from "../core/catalog-common/src/system-tabs.ts";
import { hostPluginRegistry as registry } from "../core/frontend-api/src/plugin-registry.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

/** Source import specifier of a lazy route loader (`import("./pages/X")`). */
function loaderSource(load: unknown): string | undefined {
  if (typeof load !== "function") return undefined;
  const m = /import\(["']([^"']+)["']\)/.exec(String(load));
  return m?.[1];
}

/** Every settings page with its own and its contributed sections. */
function settingsPages(): { pageId: string; pluginId: string; sections: string[] }[] {
  const registered = registry.getSettings();
  const { pages } = buildSettingsRegistry({
    pages: registered.pages.map((page) => page.descriptor),
    sections: registered.sections.map((section) => section.contribution),
  });
  return pages.map((page) => ({
    pageId: page.id,
    pluginId: page.pluginId,
    sections: page.sections.map((section) => section.id),
  }));
}

async function main(): Promise<void> {
  const { plugins, errors } = await loadFrontendPlugins();
  if (errors.length > 0) {
    console.error("Could not import some frontend plugins:");
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  for (const plugin of plugins) registry.register(plugin);
  const routes = registry.getAllRoutes().map((r) => ({
    id: r.id,
    path: r.fullPath,
    pluginId: r.pluginId,
    chrome: r.chrome,
    legacy: r.legacy ?? [],
    loader: loaderSource(r.load),
  }));
  const redirects = registry.getRedirects().map((r) => ({ path: r.path }));
  // Shell-owned routes (core/frontend/src/App.tsx): home and the IA landings.
  const shell = [
    { id: "shell.home", path: "/" },
    { id: "shell.monitors", path: "/monitors" },
    { id: "shell.explore", path: "/explore" },
    { id: "shell.settings", path: IA_SETTINGS.landing },
    { id: "shell.not-found", path: "*" },
  ];
  const out = {
    plugins: plugins.length,
    routes,
    shell,
    redirects,
    settings: settingsPages(),
    systemTabs: Object.values(SystemTabIds),
  };
  const arg = process.argv.indexOf("--out");
  if (arg !== -1 && process.argv[arg + 1]) {
    await writeFile(process.argv[arg + 1]!, JSON.stringify(out, null, 1));
  } else {
    console.log(JSON.stringify(out, null, 1));
  }
}

await main();
