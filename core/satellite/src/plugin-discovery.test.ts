import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  discoverSatellitePlugins,
  isSatellitePluginPackage,
} from "./plugin-discovery";

describe("isSatellitePluginPackage", () => {
  test("is decided by the checkstack.satellite flag, never by the name", () => {
    expect(
      isSatellitePluginPackage({
        pkg: {
          name: "@acme/odd-name",
          checkstack: { type: "backend", satellite: true },
        },
      }),
    ).toBe(true);
    expect(
      isSatellitePluginPackage({
        pkg: {
          name: "@checkstack/healthcheck-http-backend",
          checkstack: { type: "backend" },
        },
      }),
    ).toBe(false);
    expect(
      isSatellitePluginPackage({
        pkg: { checkstack: { type: "backend", satellite: false } },
      }),
    ).toBe(false);
    expect(isSatellitePluginPackage({ pkg: {} })).toBe(false);
  });
});

describe("discoverSatellitePlugins", () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "satellite-discovery-"));
    const write = async (dir: string, pkg: Record<string, unknown>) => {
      await mkdir(path.join(root, dir), { recursive: true });
      await writeFile(
        path.join(root, dir, "package.json"),
        JSON.stringify(pkg),
      );
    };
    // Flagged, but named nothing like healthcheck-*-backend.
    await write("mainframe", {
      name: "@acme/mainframe",
      main: "src/index.ts",
      checkstack: {
        type: "backend",
        pluginId: "acme-mainframe",
        satellite: true,
      },
    });
    // Named like a strategy plugin but NOT flagged.
    await write("healthcheck-fake-backend", {
      name: "@acme/healthcheck-fake-backend",
      main: "src/index.ts",
      checkstack: { type: "backend", pluginId: "healthcheck-fake" },
    });
    // Flagged single-package plugin: the backend part is its ./backend export.
    await write("combined", {
      name: "@acme/combined",
      exports: {
        "./backend": "./src/backend.ts",
        "./common": "./src/common.ts",
        "./frontend": "./src/frontend.ts",
      },
      checkstack: {
        type: "plugin",
        pluginId: "acme-combined",
        satellite: true,
      },
    });
    await mkdir(path.join(root, "not-a-package"));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("finds flagged packages by metadata, wherever they live and whatever they are called", async () => {
    const found = await discoverSatellitePlugins({
      roots: [root, path.join(root, "missing-root")],
    });
    expect(found.map((plugin) => plugin.packageName).toSorted()).toEqual([
      "@acme/combined",
      "@acme/mainframe",
    ]);
    const mainframe = found.find(
      (plugin) => plugin.packageName === "@acme/mainframe",
    );
    expect(mainframe?.entry).toBe(path.join(root, "mainframe", "src/index.ts"));
    const combined = found.find(
      (plugin) => plugin.packageName === "@acme/combined",
    );
    expect(combined?.entry).toBe(path.join(root, "combined", "src/backend.ts"));
  });
});
