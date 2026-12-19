import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { formatCompatReport, runCompat } from "./run";

const roots: string[] = [];

function write({
  root,
  files,
}: {
  root: string;
  files: Record<string, string>;
}): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
}

function snapshotJson({ names }: { names: string[] }): string {
  return JSON.stringify({
    package: "@checkstack/host",
    hasExportsMap: true,
    entryPoints: {
      ".": Object.fromEntries(names.map((name) => [name, "function"])),
    },
    patterns: [],
  });
}

function makePlugin(): string {
  const root = mkdtempSync(path.join(tmpdir(), "compat-run-"));
  roots.push(root);
  write({
    root,
    files: {
      "package.json": JSON.stringify({
        name: "demo",
        private: true,
        workspaces: ["packages/*"],
      }),
      "packages/demo-common/package.json": JSON.stringify({
        name: "@acme/demo-common",
      }),
      "packages/demo-common/src/index.ts": `export const x = 1;`,
      "packages/demo-backend/package.json": JSON.stringify({
        name: "@acme/demo-backend",
      }),
      "packages/demo-backend/src/index.ts": `
        import { kept, removed } from "@checkstack/host";
        import { x } from "@acme/demo-common";
      `,
      "packages/demo-backend/node_modules/ignored.ts": `import { nope } from "@checkstack/host";`,
      "node_modules/@checkstack/host/exports-snapshot.json": snapshotJson({
        names: ["kept"],
      }),
    },
  });
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("runCompat", () => {
  test("scans every package of a multi-package plugin against installed snapshots", () => {
    const report = runCompat({ rootDir: makePlugin() });
    expect(report.errors).toBe(1);
    const backend = report.packages.find(
      (pkg) => pkg.name === "@acme/demo-backend",
    );
    expect(backend?.findings[0]).toMatchObject({
      code: "missing-export",
      name: "removed",
      file: path.join("packages", "demo-backend", "src", "index.ts"),
      line: 2,
    });
    const text = formatCompatReport({ report });
    expect(text).toContain("ERROR");
    expect(text).toContain('does not export "removed"');
    expect(text).toContain("1 error(s)");
  });

  test("resolves host packages per importing package (isolated install)", () => {
    // Bun's isolated linker puts @checkstack/* in each workspace package's own
    // node_modules, not the root's: resolution starts from the importer.
    const root = mkdtempSync(path.join(tmpdir(), "compat-isolated-"));
    roots.push(root);
    write({
      root,
      files: {
        "package.json": JSON.stringify({ name: "demo", private: true, workspaces: ["packages/*"] }),
        "packages/demo-backend/package.json": JSON.stringify({ name: "@acme/demo-backend" }),
        "packages/demo-backend/src/index.ts": `import { kept } from "@checkstack/host";`,
        "packages/demo-backend/node_modules/@checkstack/host/exports-snapshot.json":
          snapshotJson({ names: ["kept"] }),
        "packages/demo-frontend/package.json": JSON.stringify({ name: "@acme/demo-frontend" }),
        "packages/demo-frontend/src/index.ts": `import { gone } from "@checkstack/host";`,
        "packages/demo-frontend/node_modules/@checkstack/host/exports-snapshot.json":
          snapshotJson({ names: ["kept"] }),
      },
    });
    const report = runCompat({ rootDir: root, strict: true });
    const byName = new Map(report.packages.map((pkg) => [pkg.name, pkg]));
    expect(byName.get("@acme/demo-backend")?.findings).toEqual([]);
    expect(byName.get("@acme/demo-frontend")?.findings).toMatchObject([
      { code: "missing-export", name: "gone" },
    ]);
    expect(report.errors).toBe(1);
  });

  test("--against compares with another snapshot set", () => {
    const root = makePlugin();
    write({
      root: path.join(root, "other-host"),
      files: { "host.json": snapshotJson({ names: ["kept", "removed"] }) },
    });
    const report = runCompat({ rootDir: root, against: "other-host" });
    expect(report.errors).toBe(0);
    expect(() => runCompat({ rootDir: root, against: "missing-dir" })).toThrow(
      "directory not found",
    );
  });

  test("a single-package plugin is scanned as one package", () => {
    const root = mkdtempSync(path.join(tmpdir(), "compat-single-"));
    roots.push(root);
    write({
      root,
      files: {
        "package.json": JSON.stringify({ name: "@acme/solo" }),
        "src/index.ts": `import { kept } from "@checkstack/host";`,
        "node_modules/@checkstack/host/exports-snapshot.json": snapshotJson({
          names: ["kept"],
        }),
      },
    });
    const report = runCompat({ rootDir: root });
    expect(report.packages.map((pkg) => pkg.name)).toEqual(["@acme/solo"]);
    expect(report.errors).toBe(0);
  });
});
