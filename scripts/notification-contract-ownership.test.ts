import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import * as notificationBackend from "../core/notification-backend/src/index";

/**
 * Guard: the notification contract is owned by `@checkstack/notification-backend-api`.
 *
 * `@checkstack/notification-backend` is the platform plugin; a contributor (a
 * channel, an audience sink, a follow or resource-access contributor) must
 * depend on the small contract package, never on the whole plugin (its
 * schema, routers and heavy dependencies). The plugin exports only itself, so
 * nothing can be re-exported through it by accident.
 */
const ROOT = path.join(import.meta.dir, "..");

/** Packages that RUN the plugin (a dev host and the screenshot harness), not contribute to it. */
const MAY_DEPEND_ON_THE_PLUGIN = new Set([
  "@checkstack/notification-backend",
  "@checkstack/dev-server",
  "@checkstack/screenshots",
]);

function workspacePackages(): Array<{
  name: string;
  dir: string;
  json: Record<string, unknown>;
}> {
  const out: Array<{
    name: string;
    dir: string;
    json: Record<string, unknown>;
  }> = [];
  for (const group of ["core", "plugins"]) {
    for (const entry of fs.readdirSync(path.join(ROOT, group))) {
      const file = path.join(ROOT, group, entry, "package.json");
      if (!fs.existsSync(file)) continue;
      const json = JSON.parse(fs.readFileSync(file, "utf8")) as Record<
        string,
        unknown
      >;
      out.push({ name: String(json.name), dir: path.join(group, entry), json });
    }
  }
  return out;
}

function dependenciesOf(json: Record<string, unknown>): string[] {
  return ["dependencies", "devDependencies", "peerDependencies"].flatMap(
    (section) =>
      Object.keys((json[section] as Record<string, string> | undefined) ?? {}),
  );
}

describe("notification contract ownership", () => {
  it("the notification-backend plugin exports only its default plugin", () => {
    expect(Object.keys(notificationBackend)).toEqual(["default"]);
  });

  it("no contributor depends on the notification-backend plugin", () => {
    const offenders = workspacePackages()
      .filter(
        ({ name, json }) =>
          !MAY_DEPEND_ON_THE_PLUGIN.has(name) &&
          dependenciesOf(json).includes("@checkstack/notification-backend"),
      )
      .map(({ name }) => name);
    expect(offenders).toEqual([]);
  });

  it("the contract package depends only on foundation and notification-common packages", () => {
    const contract = workspacePackages().find(
      ({ name }) => name === "@checkstack/notification-backend-api",
    );
    expect(contract).toBeDefined();
    const internal = dependenciesOf(contract!.json).filter((name) =>
      name.startsWith("@checkstack/"),
    );
    const allowed = new Set([
      "@checkstack/backend-api",
      "@checkstack/common",
      "@checkstack/notification-common",
      "@checkstack/scripts",
      "@checkstack/tsconfig",
    ]);
    expect(internal.filter((name) => !allowed.has(name))).toEqual([]);
  });

  it("no source file imports a moved symbol from the old locations", () => {
    const moved = [
      "defineNotificationStrategy",
      "NotificationStrategy",
      "notificationStrategyExtensionPoint",
      "notificationAcknowledgeActionExtensionPoint",
      "notificationResourceAccessExtensionPoint",
      "notificationAudienceExtensionPoint",
      "notificationFollowExtensionPoint",
      "notificationHooks",
    ];
    const offenders: string[] = [];
    const visit = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (
          ["node_modules", ".tsbuild", "generated", "dist"].includes(entry.name)
        )
          continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) visit(full);
        else if (
          /\.(ts|tsx)$/.test(entry.name) &&
          !entry.name.endsWith(".d.ts")
        ) {
          const text = fs.readFileSync(full, "utf8");
          for (const match of text.matchAll(
            /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"(@checkstack\/backend-api|@checkstack\/notification-backend)"/g,
          )) {
            const names = (match[1] ?? "").split(",").map((part) =>
              part
                .replace(/^\s*type\s+/, "")
                .split(" as ")[0]!
                .trim(),
            );
            for (const name of names) {
              if (moved.includes(name))
                offenders.push(
                  `${path.relative(ROOT, full)}: ${name} from ${match[2]}`,
                );
            }
          }
        }
      }
    };
    visit(path.join(ROOT, "core"));
    visit(path.join(ROOT, "plugins"));
    expect(offenders).toEqual([]);
  });
});
