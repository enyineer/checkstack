import { describe, it, expect, beforeEach, afterAll, mock } from "bun:test";
import {
  extractPluginMetadata,
  discoverLocalPlugins,
  syncPluginsToDatabase,
  type PluginMetadata,
} from "./plugin-discovery";
import * as realFs from "node:fs";
import fs from "node:fs";
import path from "node:path";

// Mock filesystem for testing.
//
// `mock.module("node:fs", …)` is PROCESS-GLOBAL in bun and is NOT undone by
// `mock.restore()`, so a partial stub would leak the broken module to every
// fs-using test that sorts after this file (e.g. the scaffold tests that call
// `mkdtempSync`/`statSync`/`writeFileSync`). Two safeguards:
//   1. The stub spreads the REAL module and overrides only the three functions
//      these tests assert on — so even while active, every other fs API works.
//   2. `afterAll` re-mocks `node:fs` back to the pristine real module, undoing
//      the override for subsequently-loaded test files.
// Named exports (namespace) and the default export, captured before mocking.
const realFsModule: typeof realFs = { ...realFs };
const realFsDefault = fs;

const mockExistsSync = mock(() => true);
const mockReadFileSync = mock(() => "{}");
const mockReaddirSync = mock(() => []);

function mockFsModule() {
  const exports = {
    ...realFsModule,
    existsSync: mockExistsSync,
    readFileSync: mockReadFileSync,
    readdirSync: mockReaddirSync,
  };
  return {
    ...exports,
    default: { ...realFsDefault, ...exports },
  };
}

mock.module("node:fs", mockFsModule);

afterAll(() => {
  // Restore the pristine fs module so later test files don't inherit the stub.
  mock.module("node:fs", () => ({
    ...realFsModule,
    default: realFsDefault,
  }));
});

describe("extractPluginMetadata", () => {
  beforeEach(() => {
    mockExistsSync.mockClear();
    mockReadFileSync.mockClear();
    mockExistsSync.mockReturnValue(true);
  });

  it("should extract metadata from valid backend plugin", () => {
    mockReadFileSync.mockReturnValue(
      JSON.stringify({
        name: "@checkstack/test-backend",
        version: "0.0.1",
        type: "module",
        checkstack: { type: "backend" },
      })
    );

    const result = extractPluginMetadata({
      pluginDir: "/fake/path/test-backend",
    });

    expect(result).toEqual({
      packageName: "@checkstack/test-backend",
      pluginPath: "/fake/path/test-backend",
      type: "backend",
      enabled: true,
      version: "0.0.1",
      publicRemote: false,
    });
  });

  it("should extract metadata from valid frontend plugin", () => {
    mockReadFileSync.mockReturnValue(
      JSON.stringify({
        name: "@checkstack/test-frontend",
        checkstack: { type: "frontend" },
      })
    );

    const result = extractPluginMetadata({
      pluginDir: "/fake/path/test-frontend",
    });

    expect(result?.type).toBe("frontend");
  });

  it("discovers a single-package plugin as one plugin of type `plugin`", () => {
    mockReadFileSync.mockReturnValue(
      JSON.stringify({
        name: "@acme/widget",
        version: "1.2.3",
        checkstack: { type: "plugin" },
      })
    );

    const result = extractPluginMetadata({ pluginDir: "/fake/path/widget" });

    expect(result).toEqual({
      packageName: "@acme/widget",
      pluginPath: "/fake/path/widget",
      type: "plugin",
      enabled: true,
      version: "1.2.3",
      publicRemote: false,
    });
  });

  it("should extract metadata from valid common plugin", () => {
    mockReadFileSync.mockReturnValue(
      JSON.stringify({
        name: "@checkstack/test-common",
        checkstack: { type: "common" },
      })
    );

    const result = extractPluginMetadata({
      pluginDir: "/fake/path/test-common",
    });

    expect(result?.type).toBe("common");
  });

  it("should return undefined if package.json is missing", () => {
    mockExistsSync.mockReturnValue(false);

    const result = extractPluginMetadata({
      pluginDir: "/fake/path/invalid",
    });

    expect(result).toBeUndefined();
  });

  it("should return undefined if package.json has no name field", () => {
    mockReadFileSync.mockReturnValue(
      JSON.stringify({
        version: "0.0.1",
      })
    );

    const result = extractPluginMetadata({
      pluginDir: "/fake/path/invalid",
    });

    expect(result).toBeUndefined();
  });

  it("should return undefined for non-plugin core (wrong suffix)", () => {
    mockReadFileSync.mockReturnValue(
      JSON.stringify({
        name: "@checkstack/not-a-plugin",
      })
    );

    const result = extractPluginMetadata({
      pluginDir: "/fake/path/not-a-plugin",
    });

    expect(result).toBeUndefined();
  });

  it("should return undefined if package.json is malformed", () => {
    mockReadFileSync.mockReturnValue("invalid json{");

    const result = extractPluginMetadata({
      pluginDir: "/fake/path/invalid",
    });

    expect(result).toBeUndefined();
  });
});

describe("discoverLocalPlugins", () => {
  beforeEach(() => {
    mockExistsSync.mockClear();
    mockReadFileSync.mockClear();
    mockReaddirSync.mockClear();
    mockExistsSync.mockReturnValue(true);
  });

  it("should discover all valid backend plugins from both core/ and plugins/", () => {
    // Mock different contents for core/ and plugins/ directories
    mockReaddirSync.mockImplementation(((dirPath: string) => {
      if (dirPath.includes("core")) {
        return [
          { isDirectory: () => true, name: "auth-backend" },
          { isDirectory: () => false, name: "README.md" }, // File, should skip
        ];
      }
      if (dirPath.includes("plugins")) {
        return [
          { isDirectory: () => true, name: "catalog-backend" },
          { isDirectory: () => true, name: "invalid-plugin" }, // No -backend suffix
        ];
      }
      return [];
    }) as typeof mockReaddirSync);

    // Mock package.json reads
    mockReadFileSync.mockImplementation(((filePath: string) => {
      if (filePath.includes("auth-backend")) {
        return JSON.stringify({ name: "@checkstack/auth-backend", checkstack: { type: "backend" } });
      }
      if (filePath.includes("catalog-backend")) {
        return JSON.stringify({ name: "@checkstack/catalog-backend", checkstack: { type: "backend" } });
      }
      if (filePath.includes("invalid-plugin")) {
        return JSON.stringify({ name: "@checkstack/invalid-plugin" }); // Missing block
      }
      return "{}";
    }) as typeof mockReadFileSync);

    const result = discoverLocalPlugins({ workspaceRoot: "/fake/workspace" });

    expect(result).toHaveLength(2);
    expect(result.map((r) => r.packageName)).toContain(
      "@checkstack/auth-backend"
    );
    expect(result.map((r) => r.packageName)).toContain(
      "@checkstack/catalog-backend"
    );
  });

  it("should filter plugins by type when type parameter is provided", () => {
    // Mock: core/ has backend and frontend, plugins/ has common
    mockReaddirSync.mockImplementation(((dirPath: string) => {
      if (dirPath.includes("core")) {
        return [
          { isDirectory: () => true, name: "auth-backend" },
          { isDirectory: () => true, name: "auth-frontend" },
        ];
      }
      if (dirPath.includes("plugins")) {
        return [{ isDirectory: () => true, name: "auth-common" }];
      }
      return [];
    }) as typeof mockReaddirSync);

    mockReadFileSync.mockImplementation(((filePath: string) => {
      if (filePath.includes("auth-backend")) {
        return JSON.stringify({ name: "@checkstack/auth-backend", checkstack: { type: "backend" } });
      }
      if (filePath.includes("auth-frontend")) {
        return JSON.stringify({ name: "@checkstack/auth-frontend", checkstack: { type: "frontend" } });
      }
      if (filePath.includes("auth-common")) {
        return JSON.stringify({ name: "@checkstack/auth-common", checkstack: { type: "common" } });
      }
      return "{}";
    }) as typeof mockReadFileSync);

    const backendResult = discoverLocalPlugins({
      workspaceRoot: "/fake/workspace",
      type: "backend",
    });
    expect(backendResult).toHaveLength(1);
    expect(backendResult[0].type).toBe("backend");

    const frontendResult = discoverLocalPlugins({
      workspaceRoot: "/fake/workspace",
      type: "frontend",
    });
    expect(frontendResult).toHaveLength(1);
    expect(frontendResult[0].type).toBe("frontend");
  });

  it("should return empty array if neither core/ nor plugins/ directory exists", () => {
    mockExistsSync.mockReturnValue(false);

    const result = discoverLocalPlugins({ workspaceRoot: "/fake/workspace" });

    expect(result).toEqual([]);
  });

  it("should skip directories without valid package.json", () => {
    mockReaddirSync.mockImplementation(((dirPath: string) => {
      if (dirPath.includes("core")) {
        return [{ isDirectory: () => true, name: "broken-backend" }];
      }
      return [];
    }) as typeof mockReaddirSync);

    mockExistsSync.mockImplementation(((filePath: string) => {
      // core/ and plugins/ directories exist
      if (filePath.endsWith("core") || filePath.endsWith("plugins")) {
        return true;
      }
      // package.json doesn't exist for broken-backend
      return !filePath.includes("broken-backend");
    }) as typeof mockExistsSync);

    const result = discoverLocalPlugins({ workspaceRoot: "/fake/workspace" });

    expect(result).toEqual([]);
  });
});

describe("syncPluginsToDatabase", () => {
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      select: mock(() => ({
        from: mock(() => ({
          where: mock(() => ({
            limit: mock(() => Promise.resolve([])),
          })),
        })),
      })),
      insert: mock(() => ({
        values: mock(() => ({ onConflictDoNothing: mock(() => Promise.resolve()) })),
      })),
      update: mock(() => ({
        set: mock(() => ({
          where: mock(() => Promise.resolve()),
        })),
      })),
    };
  });

  it("should insert new plugin that doesn't exist in database", async () => {
    const localPlugins: PluginMetadata[] = [
      {
        packageName: "@checkstack/new-backend",
        pluginPath: "/workspace/plugins/new-backend",
        type: "backend",
        enabled: true,
        version: "2.1.0",
        publicRemote: false,
      },
    ];

    // Mock: plugin doesn't exist
    mockDb.select.mockReturnValue({
      from: mock(() => ({
        where: mock(() => ({
          limit: mock(() => Promise.resolve([])),
        })),
      })),
    });

    await syncPluginsToDatabase({ localPlugins, db: mockDb });

    expect(mockDb.insert).toHaveBeenCalled();
    const insertCall = mockDb.insert.mock.results[0].value;
    expect(insertCall.values).toHaveBeenCalledWith({
      name: "@checkstack/new-backend",
      path: "/workspace/plugins/new-backend",
      type: "backend",
      enabled: true,
      isUninstallable: false,
      version: "2.1.0",
    });
  });

  it("should update path for renamed local plugin", async () => {
    const localPlugins: PluginMetadata[] = [
      {
        packageName: "@checkstack/renamed-backend",
        pluginPath: "/workspace/plugins/new-location",
        type: "backend",
        enabled: true,
        version: "1.0.0",
        publicRemote: false,
      },
    ];

    // Mock: plugin exists as local plugin (isUninstallable=false)
    mockDb.select.mockReturnValue({
      from: mock(() => ({
        where: mock(() => ({
          limit: mock(() =>
            Promise.resolve([
              {
                name: "@checkstack/renamed-backend",
                path: "/workspace/plugins/old-location",
                isUninstallable: false,
              },
            ])
          ),
        })),
      })),
    });

    await syncPluginsToDatabase({ localPlugins, db: mockDb });

    expect(mockDb.update).toHaveBeenCalled();
    const updateCall = mockDb.update.mock.results[0].value;
    expect(updateCall.set).toHaveBeenCalledWith({
      path: "/workspace/plugins/new-location",
      type: "backend",
      version: "1.0.0",
    });
  });

  it("should not modify remotely installed plugins", async () => {
    const localPlugins: PluginMetadata[] = [
      {
        packageName: "@checkstack/remote-backend",
        pluginPath: "/workspace/plugins/remote-backend",
        type: "backend",
        enabled: true,
        version: "0.0.0",
        publicRemote: false,
      },
    ];

    // Mock: plugin exists as remote plugin (isUninstallable=true)
    mockDb.select.mockReturnValue({
      from: mock(() => ({
        where: mock(() => ({
          limit: mock(() =>
            Promise.resolve([
              {
                name: "@checkstack/remote-backend",
                path: "/runtime/node_modules/@checkstack/remote-backend",
                isUninstallable: true,
              },
            ])
          ),
        })),
      })),
    });

    await syncPluginsToDatabase({ localPlugins, db: mockDb });

    // Should not call insert or update
    expect(mockDb.insert).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});
