import { afterEach, describe, expect, it, spyOn } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { extract } from "tar";
import { runPluginPack } from "./plugin-pack";

/**
 * Fixtures live under this package (not the OS temp dir) so the modules
 * doctor imports resolve `@checkstack/*` from this package's node_modules.
 */
const FIXTURE_ROOT = path.join(import.meta.dir, ".fixtures");
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (fs.existsSync(FIXTURE_ROOT) && fs.readdirSync(FIXTURE_ROOT).length === 0) {
    fs.rmdirSync(FIXTURE_ROOT);
  }
});

const MARK = (name: string) =>
  `bun -e "require('node:fs').writeFileSync('${name}.marker', '1')"`;

function writeFile({ file, content }: { file: string; content: string }): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function writePackage({
  dir,
  name,
  type,
  checkstack = {},
  pluginId = "packfixture",
}: {
  dir: string;
  name: string;
  type: "common" | "backend";
  checkstack?: Record<string, unknown>;
  pluginId?: string;
}): void {
  writeFile({
    file: path.join(dir, "package.json"),
    content: JSON.stringify({
      name,
      version: "1.2.3",
      description: "Fixture plugin",
      author: "Tests",
      license: "MIT",
      main: "src/index.ts",
      exports: { ".": { import: "./src/index.ts" } },
      checkstack: { type, ...checkstack },
      scripts: { typecheck: MARK("typecheck"), lint: MARK("lint") },
    }),
  });
  writeFile({
    file: path.join(dir, "src/index.ts"),
    content:
      type === "common"
        ? `import { definePluginMetadata } from "@checkstack/common";
export const pluginMetadata = definePluginMetadata({ pluginId: "${pluginId}", title: "Pack fixture" });
`
        : `import { createBackendPlugin } from "@checkstack/backend-api";
import { definePluginMetadata } from "@checkstack/common";
export default createBackendPlugin({
  metadata: definePluginMetadata({ pluginId: "${pluginId}", title: "Pack fixture" }),
  register() {},
});
`,
  });
}

function newRoot(): string {
  fs.mkdirSync(FIXTURE_ROOT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(FIXTURE_ROOT, "pack-"));
  created.push(dir);
  return dir;
}

/** The `package.json` inside a `bun pm pack` tarball. */
async function packedManifest({ tarball }: { tarball: string }) {
  const out = fs.mkdtempSync(path.join(path.dirname(tarball), "unpacked-"));
  await extract({ file: tarball, cwd: out });
  return JSON.parse(
    fs.readFileSync(path.join(out, "package", "package.json"), "utf8"),
  ) as { checkstack: { pluginId?: string } };
}

async function quietly<T>({ run }: { run: () => Promise<T> }): Promise<{
  result: T;
  errors: string;
}> {
  const log = spyOn(console, "log").mockImplementation(() => {});
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    const result = await run();
    return { result, errors: error.mock.calls.map((c) => c.join(" ")).join("\n") };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

describe("plugin-pack", () => {
  it("refuses to pack while doctor has findings", async () => {
    const root = newRoot();
    const pkg = path.join(root, "pkg");
    writePackage({
      dir: pkg,
      name: "pack-fixture-common",
      type: "common",
      checkstack: { pluginId: "wrong-id" },
    });
    const { result, errors } = await quietly({
      run: () =>
        runPluginPack(["--cwd", pkg, "--out-dir", path.join(root, "out"), "--skip-checks"]),
    });
    expect(result).toBe(1);
    expect(errors).toContain("[plugin-id]");
    expect(errors).toContain("refuses to pack");
    expect(fs.existsSync(path.join(root, "out"))).toBe(false);
  });

  it("writes the plugin id from the code into the packed manifest, not the source", async () => {
    const root = newRoot();
    const pkg = path.join(root, "pkg");
    writePackage({ dir: pkg, name: "pack-fixture-common", type: "common" });
    const out = path.join(root, "out");
    const { result } = await quietly({
      run: () => runPluginPack(["--cwd", pkg, "--out-dir", out, "--skip-checks"]),
    });
    expect(result).toBe(0);
    const tarball = fs
      .readdirSync(out)
      .find((file) => file.endsWith(".tgz"))!;
    expect(
      (await packedManifest({ tarball: path.join(out, tarball) })).checkstack
        .pluginId,
    ).toBe("packfixture");
    // The source manifest is restored untouched.
    const source = JSON.parse(
      fs.readFileSync(path.join(pkg, "package.json"), "utf8"),
    ) as { checkstack: { pluginId?: string } };
    expect(source.checkstack.pluginId).toBeUndefined();
  });

  it("typechecks and lints the package before packing, and --skip-checks skips both", async () => {
    const root = newRoot();
    const pkg = path.join(root, "pkg");
    writePackage({ dir: pkg, name: "pack-fixture-common", type: "common" });

    await quietly({
      run: () =>
        runPluginPack(["--cwd", pkg, "--out-dir", path.join(root, "skipped"), "--skip-checks"]),
    });
    expect(fs.existsSync(path.join(pkg, "typecheck.marker"))).toBe(false);
    expect(fs.existsSync(path.join(pkg, "lint.marker"))).toBe(false);

    const { result } = await quietly({
      run: () => runPluginPack(["--cwd", pkg, "--out-dir", path.join(root, "out")]),
    });
    expect(result).toBe(0);
    expect(fs.existsSync(path.join(pkg, "typecheck.marker"))).toBe(true);
    expect(fs.existsSync(path.join(pkg, "lint.marker"))).toBe(true);
  });

  it("bundle mode typechecks and lints every package of the bundle", async () => {
    const root = newRoot();
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "ws", private: true, workspaces: ["packages/*"] }),
    );
    const backend = path.join(root, "packages", "fixture-backend");
    const common = path.join(root, "packages", "fixture-common");
    writePackage({
      dir: backend,
      name: "fixture-backend",
      type: "backend",
      checkstack: { bundle: ["fixture-common"] },
    });
    writePackage({ dir: common, name: "fixture-common", type: "common" });

    const { result } = await quietly({
      run: () =>
        runPluginPack(["--bundle", "--cwd", backend, "--out-dir", path.join(root, "out")]),
    });
    expect(result).toBe(0);
    for (const dir of [backend, common]) {
      expect(fs.existsSync(path.join(dir, "typecheck.marker"))).toBe(true);
      expect(fs.existsSync(path.join(dir, "lint.marker"))).toBe(true);
    }
    expect(
      fs.readdirSync(path.join(root, "out")).some((f) => f.endsWith("-bundle.tgz")),
    ).toBe(true);
  });

  it("stops before packing when a package fails its typecheck", async () => {
    const root = newRoot();
    const pkg = path.join(root, "pkg");
    writePackage({ dir: pkg, name: "pack-fixture-common", type: "common" });
    const json = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8"));
    json.scripts.typecheck = "bun -e \"process.exit(3)\"";
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify(json));
    const { result, errors } = await quietly({
      run: () => runPluginPack(["--cwd", pkg, "--out-dir", path.join(root, "out")]),
    });
    expect(result).toBe(1);
    expect(errors).toContain("typecheck");
    expect(fs.existsSync(path.join(root, "out"))).toBe(false);
  });

  it("--validate-only runs doctor and nothing else", async () => {
    const root = newRoot();
    const pkg = path.join(root, "pkg");
    writePackage({ dir: pkg, name: "pack-fixture-common", type: "common" });
    const { result } = await quietly({
      run: () => runPluginPack(["--cwd", pkg, "--validate-only"]),
    });
    expect(result).toBe(0);
    expect(fs.existsSync(path.join(pkg, "typecheck.marker"))).toBe(false);
    expect(fs.existsSync(path.join(pkg, "dist"))).toBe(false);
  });
});
