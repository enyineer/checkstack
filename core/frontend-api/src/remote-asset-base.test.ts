import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "bun:test";
import { parsePluginAssetPath, pluginAssetBase } from "@checkstack/common/host";
import { remoteAssetBase } from "./remote-asset-base";

describe("remoteAssetBase", () => {
  const cases = [
    { packageName: "@acme/widget-frontend", version: "1.2.0" },
    { packageName: "widget", version: "2.0.0-rc.1+build.5" },
    { packageName: "@acme/widget-frontend" },
  ];

  it("matches the base the backend serves and parses", () => {
    for (const args of cases) {
      const base = remoteAssetBase(args);
      expect(base).toBe(pluginAssetBase(args));
      expect(parsePluginAssetPath({ requestPath: `${base}x.js` })).toEqual({
        packageName: args.packageName,
        version: args.version,
        assetPath: "x.js",
      });
    }
  });
});

describe("federation config loading", () => {
  // A remote's vite.config.ts loads federation.ts through Node, which cannot
  // load another workspace package's TypeScript source.
  it("imports no other @checkstack package from the vite config path", () => {
    for (const file of [
      "federation.ts",
      "federation-shared.ts",
      "remote-asset-base.ts",
    ]) {
      const source = readFileSync(path.join(import.meta.dir, file), "utf8");
      expect(source).not.toMatch(/^\s*(?:import|export)\b[^;]*?from\s+["']@checkstack\//m);
    }
  });
});
