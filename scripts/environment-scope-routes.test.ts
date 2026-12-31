import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { Glob } from "bun";
import { shellPageTraits } from "../core/frontend/src/shell/shell-page-traits";
import {
  bracketed,
  moduleImports,
  mountedFiles,
  pageRoutes,
  pathToEnvironmentRead,
  readsEnvironment,
  reExports,
  renderedSlots,
  slotFillers,
  type ModuleGraph,
} from "./environment-scope-routes.logic";

/**
 * Guard: the environment switch is in the top bar exactly on the pages that
 * read the environment (`scope: { environment: true }` on the route).
 *
 * The bug this pins: every page showed the switch unless it said otherwise, so
 * on more than sixty pages it changed nothing.
 */

const ROOT = join(import.meta.dir, "..");
const SOURCES = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "core/*-common/src/**/*.{ts,tsx}",
  "core/frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-common/src/**/*.{ts,tsx}",
];

function loadGraph(): ModuleGraph {
  const sources = new Map<string, string>();
  for (const pattern of SOURCES) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (/\.(test|stories)\.tsx?$/.test(file)) continue;
      const path = join(ROOT, file);
      sources.set(path, readFileSync(path, "utf8"));
    }
  }
  const packages = new Map<string, Record<string, unknown>>();
  const packageDirs = new Map<string, string>();
  for (const pattern of ["core/*/package.json", "plugins/*/package.json"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      const manifest = JSON.parse(readFileSync(join(ROOT, file), "utf8")) as {
        name: string;
        exports?: Record<string, unknown>;
      };
      packages.set(manifest.name, manifest.exports ?? {});
      packageDirs.set(manifest.name, join(ROOT, dirname(file)));
    }
  }
  const asFile = (path: string) =>
    [path, `${path}.ts`, `${path}.tsx`, join(path, "index.ts"), join(path, "index.tsx")].find(
      (candidate) => sources.has(candidate),
    );
  return {
    sources,
    resolve: ({ specifier, from }) => {
      if (specifier.startsWith(".")) return asFile(resolve(dirname(from), specifier));
      const [, name, subpath] = /^(@checkstack\/[^/]+)(\/.+)?$/.exec(specifier) ?? [];
      const dir = name && packageDirs.get(name);
      if (!name || !dir) return undefined;
      const entry = packages.get(name)?.[`.${subpath ?? ""}`];
      const target = firstPath(entry);
      return (
        (target && asFile(join(dir, target))) ??
        (subpath ? asFile(join(dir, "src", subpath)) : asFile(join(dir, "src/index")))
      );
    },
  };
}

/** The first source path of an `exports` entry (a string or conditions). */
function firstPath(entry: unknown): string | undefined {
  if (typeof entry === "string") return entry;
  if (typeof entry !== "object" || entry === null) return undefined;
  return Object.values(entry).map(firstPath).find((path) => path !== undefined);
}

const graph = loadGraph();
const fillers = new Map<string, string[]>();
for (const [file, source] of graph.sources) {
  for (const filler of slotFillers({ source })) {
    fillers.set(filler.slot, [
      ...(fillers.get(filler.slot) ?? []),
      ...mountedFiles({ graph, file, entry: filler }),
    ]);
  }
}

const show = (chain: string[] | undefined) =>
  chain?.map((file) => relative(ROOT, file)).join("\n      -> ");

describe("the environment switch", () => {
  const routes = [...graph.sources].flatMap(([file, source]) =>
    pageRoutes({ source })
      .filter((route) => route.specifiers.length > 0 || route.components.length > 0)
      .filter((route) => !route.chromeless)
      .map((route) => ({
        ...route,
        where: `${relative(ROOT, file)} ${route.route}`,
        start: mountedFiles({ graph, file, entry: route }),
      })),
  );

  test("finds the pages", () => {
    expect(routes.length).toBeGreaterThan(80);
    // Every page leads to a file, or the walk would call it "does not read".
    expect(routes.filter((route) => route.start.length === 0).map((route) => route.where)).toEqual([]);
    expect(routes.some((route) => route.declares)).toBe(true);
  });

  test("shows on every page that reads the environment", () => {
    const hidden = routes
      .filter((route) => !route.declares)
      .flatMap((route) => {
        const chain = pathToEnvironmentRead({ graph, start: route.start, fillers });
        return chain ? [`${route.where}: ${show(chain)}`] : [];
      });
    expect(hidden).toEqual([]);
  });

  test("shows on no page that ignores it", () => {
    const idle = routes
      .filter((route) => route.declares)
      .filter((route) => !pathToEnvironmentRead({ graph, start: route.start, fillers }))
      .map((route) => route.where);
    expect(idle).toEqual([]);
  });

  test("the shell's own pages follow the same rule", () => {
    const shell = join(ROOT, "core/frontend/src/shell");
    const reads = (file: string) =>
      pathToEnvironmentRead({ graph, start: [join(shell, file)], fillers }) !== undefined;
    const shows = (pathname: string) => shellPageTraits({ pathname }).scope.environment;
    expect(shows("/")).toBe(reads("HomeRoute.tsx"));
    expect(shows("/monitors")).toBe(reads("LandingPage.tsx"));
    expect(shows("/explore")).toBe(reads("LandingPage.tsx"));
    // No card of the Settings landing or a missing page counts anything per environment.
    expect(shows("/settings")).toBe(false);
    expect(shows("/no-such-page")).toBe(false);
  });
});

describe("reading the sources", () => {
  test("knows how the environment is taken from the scope", () => {
    for (const source of [
      "const scope = useGlobalScope();\nquery({ environmentId: scope.environmentId });",
      "const globalScope = useGlobalScopeOptional();\nuse(globalScope?.environmentId);",
      "const id = useGlobalScopeOptional()?.environmentId ?? null;",
      "const { environmentId } = useGlobalScope();",
    ]) {
      expect(readsEnvironment({ source })).toBe(true);
    }
    for (const source of [
      "const scope = useGlobalScope();\nrange(scope.resolved.start); other.environmentId;",
      "const row = { environmentId };",
    ]) {
      expect(readsEnvironment({ source })).toBe(false);
    }
  });

  test("follows imports, not types", () => {
    expect(
      moduleImports({
        source: `import type { A } from "./a";
import { type B } from "./b";
import { C as D, type E } from "./c";
import React from "react";
// import { F } from "./f";
const page = () => import("./page").then((m) => m);`,
      }),
    ).toEqual([
      { specifier: "./c", names: ["C"] },
      { specifier: "react", names: undefined },
      { specifier: "./page", names: undefined },
    ]);
    expect(
      reExports({ source: 'export { A as B } from "./a";\nexport * from "./c";\nexport type { T } from "./t";' }),
    ).toEqual([
      { specifier: "./a", names: new Map([["B", "A"]]) },
      { specifier: "./c", names: undefined },
    ]);
  });

  test("reads routes, loaders and slots", () => {
    const source = `const loadHub = () =>
  import("./hub").then((m) => m);
routes: [
  { route: xRoutes.routes.hub, load: loadHub, scope: { environment: true } },
  { route: xRoutes.routes.wall, load: () => import("./wall"), chrome: "none" },
],
ext.slot(HomeSlot, { component: Section, text: "a } in a string" })`;
    expect(pageRoutes({ source })).toEqual([
      { route: "xRoutes.routes.hub", declares: true, chromeless: false, specifiers: ["./hub"], components: [] },
      { route: "xRoutes.routes.wall", declares: false, chromeless: true, specifiers: ["./wall"], components: [] },
    ]);
    expect(slotFillers({ source })).toEqual([
      { slot: "HomeSlot", specifiers: [], components: ["Section"] },
    ]);
    expect(renderedSlots({ source: "<ExtensionSlot slot={HomeSlot} />; useSlotExtensions(TabSlot)" })).toEqual([
      "HomeSlot",
      "TabSlot",
    ]);
    expect(bracketed({ source: "({ a: [1] }) rest", open: 0 })).toBe("{ a: [1] }");
  });
});
