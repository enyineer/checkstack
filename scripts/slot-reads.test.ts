import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import {
  SlotReadsAnalyzer,
  contractToApiMap,
  type SlotReadViolation,
} from "./slot-reads.logic";

/**
 * Guard: every slot filler / Home section / system tab / dashboard widget
 * declares the procedures it reads (`reads` / `optionalReads`), so hosts can
 * leave it out for a caller who cannot read its content. Fails on a
 * contribution whose component, lazy target, metadata hooks or anything they
 * use (transitively, across packages) reads an undeclared procedure. Strict:
 * no baseline, no allowlist. See `slot-reads.logic.ts`.
 */

const ROOT = join(import.meta.dir, "..");

function workspacePackages(): Map<string, string> {
  const packages = new Map<string, string>();
  for (const pattern of ["core/*/package.json", "plugins/*/package.json"]) {
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      const { name } = JSON.parse(readFileSync(join(ROOT, file), "utf8")) as { name?: string };
      if (name) packages.set(name, file.replace(/\/package\.json$/, ""));
    }
  }
  return packages;
}

const readSource = (path: string): string | undefined => {
  const full = join(ROOT, path);
  return existsSync(full) ? readFileSync(full, "utf8") : undefined;
};

function contractSources(): { path: string; source: string }[] {
  const sources: { path: string; source: string }[] = [];
  for (const pattern of ["core/*-common/src/**/*.ts", "plugins/*-common/src/**/*.ts"]) {
    for (const path of new Glob(pattern).scanSync(ROOT)) {
      if (path.endsWith(".test.ts")) continue;
      sources.push({ path, source: readFileSync(join(ROOT, path), "utf8") });
    }
  }
  return sources;
}

describe("slot contributions declare what they read", () => {
  test("no contribution reads an undeclared procedure", () => {
    const analyzer = new SlotReadsAnalyzer({
      read: readSource,
      packages: workspacePackages(),
      contractToApi: contractToApiMap({ sources: contractSources() }),
    });
    const violations: SlotReadViolation[] = [];
    let registrations = 0;
    for (const pattern of [
      "core/*-frontend/src/**/*.{ts,tsx}",
      "plugins/*-frontend/src/**/*.{ts,tsx}",
      "core/*-common/src/**/*.{ts,tsx}",
      "plugins/*-common/src/**/*.{ts,tsx}",
    ]) {
      for (const path of new Glob(pattern).scanSync(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(path)) continue;
        const source = readSource(path) ?? "";
        if (!/createSlotExtension|define\w*Extension|defineHeadless|defineDashboardWidget|defineDashboardDataSource|defineSystemTab|extensionScope/.test(source)) {
          continue;
        }
        registrations++;
        violations.push(...analyzer.violations({ path }));
      }
    }
    expect(registrations).toBeGreaterThan(20);
    expect(
      violations.map(
        (v) => `${v.file}:${v.line} ${v.extension} reads undeclared ${v.undeclared.join(", ")}`,
      ),
    ).toEqual([]);
  });
});

describe("SlotReadsAnalyzer", () => {
  const files: Record<string, string> = {
    "core/demo-common/src/index.ts": `export const demoContract = {};
export const DemoApi = createClientDefinition({ plugin: meta, contract: demoContract });`,
    "core/demo-frontend/src/List.tsx": `import { DemoApi } from "@checkstack/demo-common";
export function List() {
  const client = usePluginClient(DemoApi);
  const items = client.listItems.useGatedQuery({});
  return <Row />;
}
function Row() {
  const client = usePluginClient(DemoApi);
  const more = client.getMore.useGatedQuery({});
  return null;
}`,
    "core/demo-frontend/src/Section.tsx": `export { List as Section } from "./List";`,
    "core/demo-frontend/src/index.tsx": `import { demoContract, DemoApi } from "@checkstack/demo-common";
import { Section } from "./Section";
import { rowReads } from "./reads";
const ext = extensionScope({ plugin: { pluginId: "demo" } });
export const complete = ext.slot(HomeSectionSlot, {
  id: "complete",
  component: Section,
  reads: [demoContract.listItems],
  optionalReads: [DemoApi.contract.getMore],
});
export const missing = createSlotExtension(HomeSectionSlot, {
  id: "missing",
  load: () => import("./List").then((m) => ({ default: m.List })),
  reads: [demoContract.listItems],
});
export const spread = createSlotExtension(HomeSectionSlot, {
  id: "spread",
  load: () => import("./List").then((m) => ({ default: m.List })),
  reads: [demoContract.listItems],
  optionalReads: [...rowReads],
});`,
    "core/demo-frontend/src/reads.ts": `import { DemoApi } from "@checkstack/demo-common";
export const rowReads = [DemoApi.contract.getMore] as const;`,
  };
  const analyzer = new SlotReadsAnalyzer({
    read: (path) => files[path],
    packages: new Map([["@checkstack/demo-common", "core/demo-common"]]),
    contractToApi: contractToApiMap({
      sources: [{ path: "core/demo-common/src/index.ts", source: files["core/demo-common/src/index.ts"]! }],
    }),
  });

  test("follows components, re-exports, lazy loads and nested components", () => {
    expect(
      [...analyzer.readsOf({ module: "core/demo-frontend/src/Section.tsx", name: "Section" })].toSorted(),
    ).toEqual(["DemoApi.getMore", "DemoApi.listItems"]);
  });

  test("flags a registration that reads an undeclared procedure (a spread read list counts)", () => {
    expect(analyzer.violations({ path: "core/demo-frontend/src/index.tsx" })).toEqual([
      {
        file: "core/demo-frontend/src/index.tsx",
        line: 11,
        extension: "missing",
        undeclared: ["DemoApi.getMore"],
      },
    ]);
  });
});
