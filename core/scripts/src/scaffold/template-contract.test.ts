import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import semver from "semver";
import { installPackageMetadataSchema } from "@checkstack/common";
import { HOST_SHARED_DEPENDENCIES, PLUGIN_API_VERSION } from "@checkstack/common/host";
import { prepareTemplateData } from "../utils/template";
import { dependencyRange } from "./dependency-ranges";
import { REPO_ROOT } from "./fixture-workspace";
import {
  PLUGIN_LAYOUTS,
  scaffoldPluginSet,
  scaffoldSinglePackage,
  TEMPLATES_DIR,
} from "./scaffold-plugin";

/**
 * What a scaffolded package.json states about the host it is built for, kept
 * in step with the contract in `@checkstack/common`: `zod` is shared with the
 * host at runtime (one copy), and `checkstack.apiVersion` names the plugin API
 * generation. Neither may be a literal in a template that can drift.
 */

/** Every `package.json.hbs` under the templates, relative to `templates/`. */
function packageTemplates(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "package.json.hbs") {
        found.push(path.relative(TEMPLATES_DIR, full));
      }
    }
  };
  walk(TEMPLATES_DIR);
  return found.toSorted();
}

/** The installable package templates: the ones whose manifest carries a `checkstack.engines`. */
const INSTALLABLE = ["backend", "backend-api", "common", "frontend", "plugin"];

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** A monorepo root whose release is 1.4.2 (what `engines` is derived from). */
function makeMonorepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "template-contract-"));
  tmpDirs.push(root);
  fs.mkdirSync(path.join(root, "core", "release"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "core", "release", "package.json"),
    JSON.stringify({ name: "@checkstack/release", version: "1.4.2" }),
  );
  return root;
}

function readPackage({ file }: { file: string }) {
  return JSON.parse(fs.readFileSync(file, "utf8")) as {
    checkstack?: Record<string, unknown>;
    dependencies?: Record<string, string>;
  };
}

describe("third-party versions of the package templates", () => {
  it("come from this package's manifest, never from a literal in a template", () => {
    for (const template of packageTemplates()) {
      const text = fs.readFileSync(path.join(TEMPLATES_DIR, template), "utf8");
      const literals = [...text.matchAll(/^\s*"([^"]+)":\s*"[\^~]?\d[^"]*",?$/gm)].map(
        (match) => match[1],
      );
      expect(literals, template).toEqual([]);
    }
  });

  it("are the versions the platform itself uses", () => {
    const own = (dir: string) => {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(REPO_ROOT, dir, "package.json"), "utf8"),
      ) as Record<string, Record<string, string> | undefined>;
      return { ...pkg.peerDependencies, ...pkg.dependencies, ...pkg.devDependencies };
    };
    // One package of the repository that really runs on each of them.
    for (const [name, dir] of [
      ["drizzle-kit", "core/backend"],
      ["@vitejs/plugin-react", "core/dev-server"],
      ["vite", "core/dev-server"],
      ["react-router", "core/frontend"],
      ["@tanstack/react-query", "core/frontend"],
      ["lucide-react", "core/frontend"],
      ["@playwright/test", "core/create-checkstack-plugin"],
      ["eslint", "."],
      ["typescript-eslint", "."],
      ["eslint-plugin-react-hooks", "."],
      ["@typescript/native-preview", "."],
      ["@changesets/cli", "."],
    ] as const) {
      const range = own(dir)[name];
      expect(range, `${dir} declares ${name}`).toBeDefined();
      expect(
        semver.intersects(dependencyRange({ name }), range!),
        `${name}: a scaffold gets ${dependencyRange({ name })}, ${dir} uses ${range}`,
      ).toBe(true);
    }
  });

  it("ask for the host's React or later, so one copy serves the plugin and the host", () => {
    for (const name of ["react", "react-dom"]) {
      const range = dependencyRange({ name });
      expect(range).toMatch(/^\^19\./);
      expect(semver.satisfies("19.99.0", range)).toBe(true);
    }
  });

  it("name what to do when a template asks for an unknown package", () => {
    expect(() => dependencyRange({ name: "left-pad" })).toThrow(
      /Add it to the devDependencies of core\/scripts\/package.json/,
    );
  });

  it("is declared by every template that imports zod (common, backend-api, plugin)", () => {
    const withZod = packageTemplates().filter((template) =>
      fs
        .readFileSync(path.join(TEMPLATES_DIR, template), "utf8")
        .includes('"zod"'),
    );
    expect(withZod).toEqual(
      expect.arrayContaining([
        "backend-api/package.json.hbs",
        "common/package.json.hbs",
        "plugin/package.json.hbs",
      ]),
    );
  });
});

describe("checkstack.apiVersion of the package templates", () => {
  it("is rendered from the host contract, never a literal, in every installable template", () => {
    for (const type of INSTALLABLE) {
      const text = fs.readFileSync(
        path.join(TEMPLATES_DIR, type, "package.json.hbs"),
        "utf8",
      );
      expect(text).toContain('"apiVersion": {{apiVersion}}');
    }
  });

  it("is taken from PLUGIN_API_VERSION by the template data", () => {
    const data = prepareTemplateData({
      baseName: "widget",
      pluginType: "backend",
      description: "Widget",
    });
    expect(data.apiVersion).toBe(PLUGIN_API_VERSION);
  });

  it("is written into every generated package.json of the three-package layout", async () => {
    const rootDir = makeMonorepo();
    const result = await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir, location: "plugins", ownership: { author: "Ada", license: "MIT" } },
      baseName: "widget",
      description: "Widget plugin",
      types: ["common", "backend-api", "backend", "frontend"],
      io: { log: () => {}, warn: () => {} },
    });
    expect(result.results).toHaveLength(4);
    for (const { targetDir } of result.results) {
      const pkg = readPackage({ file: path.join(targetDir, "package.json") });
      expect(pkg.checkstack?.apiVersion).toBe(PLUGIN_API_VERSION);
      const parsed = installPackageMetadataSchema.safeParse(pkg);
      expect(parsed.success).toBe(true);
    }
  });

  it("is written into the single-package layout, and every layout is listed", async () => {
    expect(PLUGIN_LAYOUTS).toEqual(["single", "packages"]);
    const rootDir = makeMonorepo();
    const result = await scaffoldSinglePackage({
      mode: { kind: "monorepo", rootDir, location: "plugins", ownership: { author: "Ada", license: "MIT" } },
      baseName: "widget",
      description: "Widget plugin",
      io: { log: () => {}, warn: () => {} },
    });
    const pkg = readPackage({ file: path.join(result.targetDir, "package.json") });
    expect(pkg.checkstack?.apiVersion).toBe(PLUGIN_API_VERSION);
    expect(pkg.dependencies?.zod).toBeDefined();
    expect(semver.intersects(pkg.dependencies!.zod!, HOST_SHARED_DEPENDENCIES.zod!)).toBe(true);
  });

  it("is written with a host-compatible zod into the common package", async () => {
    const rootDir = makeMonorepo();
    const result = await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir, location: "plugins", ownership: { author: "Ada", license: "MIT" } },
      baseName: "widget",
      description: "Widget plugin",
      types: ["common"],
      io: { log: () => {}, warn: () => {} },
    });
    const pkg = readPackage({
      file: path.join(result.results[0]!.targetDir, "package.json"),
    });
    expect(
      semver.intersects(pkg.dependencies!.zod!, HOST_SHARED_DEPENDENCIES.zod!),
    ).toBe(true);
  });
});
