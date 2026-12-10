import { describe, it, expect } from "bun:test";
import path from "node:path";
import { resolveCorePluginDeps } from "./dev-deps-resolver";

/** A virtual node_modules tree: file path -> contents. */
type Fs = Record<string, string>;

const ROOT = "/plugin-author/repo";
const FALLBACK = "/dev-server-install";
const AUTH_PKG = {
  name: "@checkstack/auth-backend",
  main: "src/index.ts",
  checkstack: { type: "backend", pluginId: "auth" },
};
const pluginPkg = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: "@my-org/widget-backend",
    checkstack: { type: "backend", pluginId: "widget" },
    ...extra,
  });

/** Resolves `<pkg>/package.json` against the `node_modules` next to `from`. */
const resolveNextTo =
  (fs: Fs) =>
  (from: string, request: string): string | undefined => {
    const candidate = `${path.dirname(from)}/node_modules/${request}`;
    return fs[candidate] === undefined ? undefined : candidate;
  };

const readFrom =
  (fs: Fs) =>
  (p: string): string => {
    const text = fs[p];
    if (text === undefined) throw new Error(`ENOENT: ${p}`);
    return text;
  };

describe("resolveCorePluginDeps: auth-backend (dev personas)", () => {
  it("includes auth-backend although the plugin does not depend on it, found in the dev server's own install", () => {
    const fs: Fs = {
      [`${ROOT}/package.json`]: pluginPkg(),
      [`${FALLBACK}/node_modules/@checkstack/auth-backend/package.json`]:
        JSON.stringify(AUTH_PKG),
    };
    const resolved = resolveCorePluginDeps({
      pluginDir: ROOT,
      readFile: readFrom(fs),
      fallbackDir: FALLBACK,
      resolveFrom: resolveNextTo(fs),
    });
    expect(resolved.map((r) => r.name)).toEqual(["@checkstack/auth-backend"]);
    expect(resolved[0].modulePath).toBe(
      path.resolve(
        `${FALLBACK}/node_modules/@checkstack/auth-backend`,
        "src/index.ts",
      ),
    );
  });

  it("prefers the plugin's own copy over the dev server's", () => {
    const fs: Fs = {
      [`${ROOT}/package.json`]: pluginPkg(),
      [`${ROOT}/node_modules/@checkstack/auth-backend/package.json`]:
        JSON.stringify(AUTH_PKG),
      [`${FALLBACK}/node_modules/@checkstack/auth-backend/package.json`]:
        JSON.stringify(AUTH_PKG),
    };
    const resolved = resolveCorePluginDeps({
      pluginDir: ROOT,
      readFile: readFrom(fs),
      fallbackDir: FALLBACK,
      resolveFrom: resolveNextTo(fs),
    });
    expect(resolved[0].modulePath.startsWith(ROOT)).toBe(true);
  });

  it("does not duplicate auth-backend when the plugin already depends on it", () => {
    const fs: Fs = {
      [`${ROOT}/package.json`]: pluginPkg({
        dependencies: { "@checkstack/auth-backend": "^1.0.0" },
      }),
      [`${ROOT}/node_modules/@checkstack/auth-backend/package.json`]:
        JSON.stringify(AUTH_PKG),
    };
    const resolved = resolveCorePluginDeps({
      pluginDir: ROOT,
      readFile: readFrom(fs),
      fallbackDir: FALLBACK,
      resolveFrom: resolveNextTo(fs),
    });
    expect(
      resolved.filter((r) => r.name === "@checkstack/auth-backend"),
    ).toHaveLength(1);
  });

  it("brings auth-backend's own backend dependencies (resolved from its directory) so it can boot", () => {
    const authDir = `${FALLBACK}/node_modules/@checkstack/auth-backend`;
    const fs: Fs = {
      [`${ROOT}/package.json`]: pluginPkg(),
      [`${authDir}/package.json`]: JSON.stringify({
        ...AUTH_PKG,
        dependencies: { "@checkstack/notification-backend": "workspace:*" },
      }),
      // Installed next to auth-backend, NOT next to the plugin: an isolated
      // node_modules layout only exposes a package's own dependencies.
      [`${authDir}/node_modules/@checkstack/notification-backend/package.json`]:
        JSON.stringify({
          name: "@checkstack/notification-backend",
          checkstack: { type: "backend", pluginId: "notification" },
        }),
    };
    const resolved = resolveCorePluginDeps({
      pluginDir: ROOT,
      readFile: readFrom(fs),
      fallbackDir: FALLBACK,
      resolveFrom: resolveNextTo(fs),
    });
    expect(resolved.map((r) => r.name).toSorted()).toEqual([
      "@checkstack/auth-backend",
      "@checkstack/notification-backend",
    ]);
  });

  it("skips it quietly when it is installed nowhere", () => {
    const fs: Fs = { [`${ROOT}/package.json`]: pluginPkg() };
    expect(
      resolveCorePluginDeps({
        pluginDir: ROOT,
        readFile: readFrom(fs),
        fallbackDir: FALLBACK,
        resolveFrom: resolveNextTo(fs),
      }),
    ).toEqual([]);
  });
});
