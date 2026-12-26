import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  auditDuplicateSingletons,
  auditOwnership,
  auditThirdPartyId,
} from "./identity";

const tmp: string[] = [];
afterEach(() => {
  for (const dir of tmp.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const messages = (findings: ReadonlyArray<{ message: string }>) =>
  findings.map(({ message }) => message);

describe("auditThirdPartyId", () => {
  const audit = (pluginId: string, packageName = "@acme/widget") =>
    messages(auditThirdPartyId({ packageName, pluginId }));

  it("refuses the id of a built-in plugin and an id the host would refuse", () => {
    expect(audit("healthcheck")).toEqual([
      expect.stringContaining("belongs to a built-in Checkstack plugin"),
    ]);
    expect(audit("Feed Watch")).toHaveLength(1);
    expect(audit("feedwatch")).toEqual([]);
  });

  it("leaves the platform's own packages alone", () => {
    expect(audit("healthcheck", "@checkstack/healthcheck-common")).toEqual([]);
  });
});

describe("auditOwnership", () => {
  it("finds Checkstack's author, license and repository on somebody else's plugin", () => {
    expect(
      messages(
        auditOwnership({
          pkg: {
            name: "@acme/widget",
            author: { name: "Checkstack contributors" },
            license: "Elastic-2.0",
            repository: { type: "git", url: "git+https://github.com/enyineer/checkstack.git" },
          },
        }),
      ),
    ).toEqual([
      expect.stringContaining("as the author"),
      expect.stringContaining("choose its license"),
      expect.stringContaining("Set it to your own"),
    ]);
  });

  it("asks for a missing author and license, and accepts the author's own", () => {
    expect(auditOwnership({ pkg: { name: "@acme/widget" } })).toHaveLength(2);
    expect(
      auditOwnership({
        pkg: {
          name: "@acme/widget",
          author: "Ada",
          license: "MIT",
          repository: "https://github.com/acme/checkstack-widget",
        },
      }),
    ).toEqual([]);
  });
});

describe("auditDuplicateSingletons", () => {
  function install(packages: Record<string, { name: string; version: string }>): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-singletons-"));
    tmp.push(root);
    for (const [dir, manifest] of Object.entries(packages)) {
      const target = path.join(root, dir);
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(path.join(target, "package.json"), JSON.stringify(manifest));
    }
    return root;
  }
  const pkg = { dependencies: { react: "^19.2.0" }, devDependencies: { "@checkstack/ui": "^1.0.0" } };

  it("finds a second React beside the platform's, with both versions and the fix", () => {
    const dir = install({
      "node_modules/react": { name: "react", version: "19.3.1" },
      "node_modules/@checkstack/ui": { name: "@checkstack/ui", version: "1.0.0" },
      "node_modules/@checkstack/ui/node_modules/react": { name: "react", version: "19.2.7" },
    });
    const [message, ...rest] = messages(auditDuplicateSingletons({ dir, pkg }));
    expect(rest).toEqual([]);
    expect(message).toContain("19.3.1 (for this package)");
    expect(message).toContain("19.2.7 (for @checkstack/ui)");
    expect(message).toContain('"overrides": { "react": "19.2.7" }');
  });

  it("accepts one shared copy", () => {
    const dir = install({
      "node_modules/react": { name: "react", version: "19.3.1" },
      "node_modules/@checkstack/ui": { name: "@checkstack/ui", version: "1.0.0" },
    });
    expect(auditDuplicateSingletons({ dir, pkg })).toEqual([]);
  });
});
