import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HOST_FRONTENDS } from "./dev-host-frontends";
import { literalGlob, renderLocalPlugins, sourceEntries } from "./dev-local-plugins";

type Sources = Record<string, { load: () => Promise<unknown>; firstParty: boolean }>;

/** Evaluate the rendered module against a stand-in host list and plugin. */
async function evaluate({
  packages,
  withEntry = true,
}: {
  packages: string[];
  withEntry?: boolean;
}): Promise<Sources> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "local-plugins-"));
  try {
    const hostFrontendsFile = path.join(dir, "host.js");
    fs.writeFileSync(
      hostFrontendsFile,
      `export const HOST_FRONTENDS = { "@checkstack/a-frontend": async () => "a", "@checkstack/b-frontend": async () => "b" };`,
    );
    const entry = path.join(dir, "plugin.js");
    fs.writeFileSync(entry, `export default "the plugin";`);
    const file = path.join(dir, "local-plugins.js");
    fs.writeFileSync(
      file,
      renderLocalPlugins({
        plugin: { packages, entry: withEntry ? entry : undefined },
        hostFrontendsFile,
      }),
    );
    const module = (await import(file)) as { localPlugins: () => Sources };
    const sources = module.localPlugins();
    // Resolve while the files still exist.
    for (const source of Object.values(sources)) await source.load();
    return sources;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("renderLocalPlugins", () => {
  it("loads the platform's frontends and the plugin, the plugin as third-party", async () => {
    const sources = await evaluate({ packages: ["@acme/widget"] });
    expect(
      Object.entries(sources).map(([name, { firstParty }]) => [name, firstParty]),
    ).toEqual([
      ["@checkstack/a-frontend", true],
      ["@checkstack/b-frontend", true],
      ["@acme/widget", false],
    ]);
  });

  it("shows the platform alone for a plugin without a frontend", async () => {
    const sources = await evaluate({ packages: ["@acme/check-backend"], withEntry: false });
    expect(Object.keys(sources)).toEqual([
      "@checkstack/a-frontend",
      "@checkstack/b-frontend",
    ]);
  });

  it("does not register a platform plugin twice while it is under development", async () => {
    const sources = await evaluate({
      packages: ["@checkstack/a-backend", "@checkstack/a-frontend"],
    });
    expect(Object.keys(sources)).toEqual(["@checkstack/b-frontend", "@checkstack/a-backend"]);
    expect(sources["@checkstack/a-backend"]?.firstParty).toBe(true);
  });

  it("keeps the interface of the module it replaces", () => {
    const original = fs.readFileSync(
      path.resolve(import.meta.dirname, "../../frontend/src/local-plugins.ts"),
      "utf8",
    );
    expect(original).toContain("export function localPlugins()");
    expect(original.match(/^export (?:function|const|class) \w+/gm)).toEqual([
      "export function localPlugins",
    ]);
  });
});

describe("literalGlob", () => {
  it("matches a path that holds glob characters", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glob (x) [y] "));
    try {
      const file = path.join(dir, "main.tsx");
      fs.writeFileSync(file, "");
      const matches = [
        ...new Bun.Glob(literalGlob({ file })).scanSync({ cwd: "/", absolute: true }),
      ];
      expect(matches).toEqual([file]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("sourceEntries", () => {
  it("names every platform frontend's own entry, which Vite does not look into by itself", () => {
    const entries = sourceEntries({ names: Object.keys(HOST_FRONTENDS) });
    for (const name of Object.keys(HOST_FRONTENDS)) {
      const folder = `/${name.replace("@checkstack/", "")}/`;
      expect(entries.some((entry) => entry.includes(folder)), name).toBe(true);
    }
    expect(entries.every((entry) => fs.existsSync(entry))).toBe(true);
  });
});
