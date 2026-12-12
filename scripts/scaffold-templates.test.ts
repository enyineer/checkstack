import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findChangesetIssues } from "./check-changesets.logic";
import {
  FULL_PLUGIN_TYPES,
  PACKAGE_TYPES,
  renderInitialChangeset,
  scaffoldPluginSet,
  scaffoldStandaloneRoot,
  writeMonorepoChangeset,
  type PackageType,
} from "../core/scripts/src/scaffold";
import { registerHelpers } from "../core/scripts/src/utils/template";

/**
 * Renders EVERY scaffold template with sample data and proves the output is
 * well formed: changesets parse the way `changeset version` reads them, source
 * files parse, JSON/TOML are valid. Guards against an editor or formatter
 * reflowing a `.hbs` file into one line (which silently produces broken
 * output that only fails later, inside a freshly scaffolded plugin).
 */

const BASE_NAME = "widget";
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scaffold-templates-"));
  tmpDirs.push(dir);
  return dir;
}

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

const transpilers = {
  ts: new Bun.Transpiler({ loader: "ts" }),
  tsx: new Bun.Transpiler({ loader: "tsx" }),
  js: new Bun.Transpiler({ loader: "js" }),
};

/** Throws a readable error naming the file when its content is malformed. */
function assertWellFormed({ file, root }: { file: string; root: string }) {
  const rel = path.relative(root, file);
  const content = fs.readFileSync(file, "utf8");
  const ext = path.extname(file);
  try {
    switch (ext) {
      case ".ts": {
        transpilers.ts.transformSync(content);
        break;
      }
      case ".tsx": {
        transpilers.tsx.transformSync(content);
        break;
      }
      case ".mjs": {
        transpilers.js.transformSync(content);
        break;
      }
      case ".json": {
        JSON.parse(content);
        break;
      }
      case ".toml": {
        Bun.TOML.parse(content);
        break;
      }
    }
  } catch (error) {
    throw new Error(`${rel} is not well formed: ${String(error)}`);
  }
  // A reflowed template collapses to one or two very long lines.
  if ([".ts", ".tsx", ".json", ".toml", ".md"].includes(ext)) {
    const lines = content.trimEnd().split("\n").length;
    if (content.length > 200) {
      expect({ rel, lines: lines > 3 }).toEqual({ rel, lines: true });
    }
  }
}

const workspaceRoot = makeTmpDir();
let packageNames: string[] = [];

beforeAll(async () => {
  registerHelpers();
  // A scaffold derives `checkstack.engines` from the checkout's release.
  fs.mkdirSync(path.join(workspaceRoot, "core", "release"), { recursive: true });
  fs.writeFileSync(
    path.join(workspaceRoot, "core", "release", "package.json"),
    JSON.stringify({ name: "@checkstack/release", version: "1.2.3" }),
  );
  const { packageNames: names } = await scaffoldPluginSet({
    mode: { kind: "monorepo", rootDir: workspaceRoot, location: "plugins" },
    baseName: BASE_NAME,
    description: "Widget plugin",
    types: PACKAGE_TYPES,
    io: { log: () => {}, warn: () => {} },
  });
  packageNames = names;
});

afterAll(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("scaffold templates render well-formed output", () => {
  for (const type of PACKAGE_TYPES) {
    it(`${type}: every generated file parses`, () => {
      const dir = path.join(workspaceRoot, "plugins", `${BASE_NAME}-${type}`);
      const files = listFiles(dir);
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        assertWellFormed({ file, root: dir });
      }
    });

    it(`${type}: ships no per-package changeset (changesets reads only the root)`, () => {
      const dir = path.join(workspaceRoot, "plugins", `${BASE_NAME}-${type}`);
      expect(fs.existsSync(path.join(dir, ".changeset"))).toBe(false);
    });
  }

  it("common: plugin-metadata.ts keeps its structure", () => {
    const src = fs.readFileSync(
      path.join(
        workspaceRoot,
        "plugins",
        `${BASE_NAME}-common`,
        "src",
        "plugin-metadata.ts",
      ),
      "utf8",
    );
    expect(src).toContain(`  pluginId: "${BASE_NAME}",`);
    expect(src).not.toContain(`"${BASE_NAME}-common"`);
  });

  it("frontend: bunfig.toml is valid TOML with the test preload", () => {
    const toml = Bun.TOML.parse(
      fs.readFileSync(
        path.join(
          workspaceRoot,
          "plugins",
          `${BASE_NAME}-frontend`,
          "bunfig.toml",
        ),
        "utf8",
      ),
    ) as { test?: { preload?: string[] } };
    expect(toml.test?.preload).toEqual([
      "@checkstack/test-utils-frontend/setup",
    ]);
  });

  it("standalone root: every generated file parses and the changeset is valid", () => {
    const root = makeTmpDir();
    scaffoldStandaloneRoot({
      rootDir: root,
      baseName: BASE_NAME,
      description: "Widget plugin",
      packageScope: "acme",
      io: { log: () => {}, warn: () => {} },
    });
    for (const file of listFiles(root)) {
      assertWellFormed({ file, root });
    }
    const trio = new Set(FULL_PLUGIN_TYPES.map((t) => `@acme/${BASE_NAME}-${t}`));
    const changeset = path.join(root, ".changeset", "initial.md");
    expect(
      findChangesetIssues({
        file: changeset,
        content: fs.readFileSync(changeset, "utf8"),
        workspacePackages: trio,
      }),
    ).toEqual([]);
  });
});

describe("monorepo scaffold changeset", () => {
  it("writes ONE valid root changeset naming every created package", () => {
    const root = makeTmpDir();
    const file = writeMonorepoChangeset({
      rootDir: root,
      baseName: BASE_NAME,
      description: "Widget plugin",
      packageNames: packageNames,
    });
    expect(path.dirname(file)).toBe(path.join(root, ".changeset"));
    expect(fs.readdirSync(path.join(root, ".changeset"))).toHaveLength(1);
    expect(
      findChangesetIssues({
        file,
        content: fs.readFileSync(file, "utf8"),
        workspacePackages: new Set(packageNames),
      }),
    ).toEqual([]);
    const content = fs.readFileSync(file, "utf8");
    for (const name of packageNames) {
      expect(content).toContain(`"${name}": minor`);
    }
  });

  it("renders frontmatter one package per line", () => {
    expect(
      renderInitialChangeset({
        baseName: "my-widget",
        description: "Does widgets",
        packageNames: ["@checkstack/my-widget-common", "@checkstack/my-widget-backend"],
      }),
    ).toBe(
      [
        "---",
        '"@checkstack/my-widget-common": minor',
        '"@checkstack/my-widget-backend": minor',
        "---",
        "",
        "Initial release of the MyWidget plugin.",
        "",
        "Does widgets",
        "",
      ].join("\n"),
    );
  });
});

describe("backend checkstack.bundle", () => {
  async function scaffoldBackend({
    types,
    existingSibling,
  }: {
    types: PackageType[];
    existingSibling?: PackageType;
  }) {
    const root = makeTmpDir();
    fs.mkdirSync(path.join(root, "core", "release"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "core", "release", "package.json"),
      JSON.stringify({ name: "@checkstack/release", version: "1.2.3" }),
    );
    if (existingSibling) {
      fs.mkdirSync(path.join(root, "plugins", `${BASE_NAME}-${existingSibling}`), {
        recursive: true,
      });
    }
    await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir: root, location: "plugins" },
      baseName: BASE_NAME,
      description: "Widget plugin",
      types,
      io: { log: () => {}, warn: () => {} },
    });
    const pkg = JSON.parse(
      fs.readFileSync(
        path.join(root, "plugins", `${BASE_NAME}-backend`, "package.json"),
        "utf8",
      ),
    ) as { checkstack: { bundle?: string[] } };
    return pkg.checkstack.bundle;
  }

  it("lists common and frontend for a full plugin", async () => {
    expect(await scaffoldBackend({ types: [...FULL_PLUGIN_TYPES] })).toEqual([
      `@checkstack/${BASE_NAME}-common`,
      `@checkstack/${BASE_NAME}-frontend`,
    ]);
  });

  it("lists nothing for a lone backend", async () => {
    expect(await scaffoldBackend({ types: ["backend"] })).toBeUndefined();
  });

  it("lists only the common package that already exists next to a lone backend", async () => {
    expect(
      await scaffoldBackend({ types: ["backend"], existingSibling: "common" }),
    ).toEqual([`@checkstack/${BASE_NAME}-common`]);
  });
});
