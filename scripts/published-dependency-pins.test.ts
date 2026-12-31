import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Guard: a fresh install of the published packages gets the versions this
 * repository tests.
 *
 * `overrides` in the root `package.json` only work here. An author who installs
 * `@checkstack/*` gets what each package's own ranges allow, so a version that
 * is held back (or a family that must move as one) has to be in those ranges
 * too. Otherwise a new release of the dependency breaks every new plugin
 * overnight while this repository stays green.
 */
const ROOT = path.resolve(import.meta.dirname, "..");

const Manifest = z.object({
  name: z.string(),
  private: z.boolean().optional(),
  dependencies: z.record(z.string(), z.string()).default({}),
  peerDependencies: z.record(z.string(), z.string()).default({}),
});

const published = ["core", "plugins"].flatMap((group) =>
  fs
    .readdirSync(path.join(ROOT, group))
    .map((name) => path.join(ROOT, group, name, "package.json"))
    .filter((file) => fs.existsSync(file))
    .map((file) => Manifest.parse(JSON.parse(fs.readFileSync(file, "utf8"))))
    .filter((manifest) => !manifest.private),
);

/** Packages of one version line: two versions side by side do not work together. */
const FAMILIES: Record<string, (name: string) => boolean> = {
  "@orpc/*": (name) => name.startsWith("@orpc/"),
  "better-auth": (name) => name === "better-auth" || name.startsWith("@better-auth/"),
};

/**
 * What the plugin and the host share at run time. A package that declares it as
 * its own dependency can bring a second copy; a peer uses the one that is there.
 */
const PEERS = ["react", "react-dom", "react-router", "@tanstack/react-query"];
/** The host application itself: it brings the copies the peers use. */
const HOST = "@checkstack/frontend";

/**
 * Packages are published as TypeScript, so an author's compiler reads their
 * sources: the types those need have to come with the package.
 */
const TYPED_BY: Record<string, string> = {
  react: "@types/react",
  "react-dom": "@types/react-dom",
};

describe("dependencies of the published packages", () => {
  it("bring the types of the browser libraries every plugin page is built on", () => {
    const missing = published
      .filter(({ name }) => name === "@checkstack/ui" || name === "@checkstack/frontend-api")
      .flatMap(({ name, dependencies, peerDependencies }) =>
        Object.entries(TYPED_BY)
          .filter(([library]) => peerDependencies[library] && !dependencies[TYPED_BY[library]!])
          .map(([, types]) => `${name}: ${types}`),
      );
    expect(missing).toEqual([]);
  });

  for (const [family, matches] of Object.entries(FAMILIES)) {
    it(`pin ${family} to one exact version`, () => {
      const versions = new Map<string, string[]>();
      for (const { name, dependencies, peerDependencies } of published) {
        for (const [dependency, range] of [
          ...Object.entries(dependencies),
          ...Object.entries(peerDependencies),
        ]) {
          if (!matches(dependency)) continue;
          versions.set(range, [...(versions.get(range) ?? []), `${name}: ${dependency}`]);
        }
      }
      expect([...versions.keys()], JSON.stringify([...versions])).toHaveLength(1);
      expect([...versions.keys()][0]).toMatch(/^\d+\.\d+\.\d+$/);
    });
  }

  it("take the browser singletons as peers, with a range that admits later releases", () => {
    const wrong = published.flatMap(({ name, dependencies, peerDependencies }) =>
      PEERS.flatMap((singleton) => {
        const problems: string[] = [];
        if (name !== HOST && dependencies[singleton]) {
          problems.push(`${name} depends on ${singleton}; make it a peerDependency`);
        }
        const range = peerDependencies[singleton] ?? dependencies[singleton];
        if (range && !range.startsWith("^")) {
          problems.push(`${name} wants ${singleton} ${range}; use a caret range`);
        }
        return problems;
      }),
    );
    expect(wrong).toEqual([]);
  });
});
