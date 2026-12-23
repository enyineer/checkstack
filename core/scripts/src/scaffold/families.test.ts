import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { PLUGIN_ID_REGEX } from "@checkstack/common";
import {
  FAMILY_IDS,
  PLUGIN_FAMILIES,
  describeFamilies,
  familyBaseName,
  familyLocalName,
  getFamily,
} from "./families";
import { REPO_ROOT, repoWorkspacePackages } from "./fixture-workspace";
import { FAMILY_TEMPLATES_DIR } from "./scaffold-family";

const DOCS_PAGE = path.join(
  REPO_ROOT,
  "docs/src/content/docs/developer-guide/getting-started/plugin-families.md",
);

describe("the family registry", () => {
  it("lists every id once, in the order of FAMILY_IDS", () => {
    expect(PLUGIN_FAMILIES.map((family) => family.id)).toEqual([...FAMILY_IDS]);
    expect(new Set(FAMILY_IDS).size).toBe(FAMILY_IDS.length);
  });

  it("covers the families the 1.0 extensibility work promises", () => {
    expect<string[]>([...FAMILY_IDS].toSorted()).toEqual(
      [
        "healthcheck-strategy",
        "notification-channel",
        "auth-strategy",
        "integration-provider",
        "automation-action",
        "storage-backend",
        "cache-backend",
        "queue-backend",
        "secrets-backend",
        "speech-engine",
        "status-widget",
        "dashboard-widget",
        "flow-node-type",
      ].toSorted(),
    );
  });

  it("gives every family a valid plugin id prefix and a unique one", () => {
    const prefixes = PLUGIN_FAMILIES.map((family) => family.namePrefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const family of PLUGIN_FAMILIES) {
      expect(family.namePrefix.endsWith("-")).toBe(true);
      expect(PLUGIN_ID_REGEX.test(`${family.namePrefix}acme`)).toBe(true);
      // No prefix swallows another: `status-widget-` would shadow `status-`.
      for (const other of prefixes) {
        if (other !== family.namePrefix) {
          expect(family.namePrefix.startsWith(other)).toBe(false);
        }
      }
    }
  });

  it("has a template directory for every package type of a family, and none besides", () => {
    for (const family of PLUGIN_FAMILIES) {
      const dir = path.join(FAMILY_TEMPLATES_DIR, family.id);
      const present = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .toSorted();
      expect(present).toEqual([...family.packageTypes].toSorted());
    }
    const onDisk = fs
      .readdirSync(FAMILY_TEMPLATES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
      .map((entry) => entry.name)
      .toSorted();
    expect(onDisk).toEqual([...FAMILY_IDS].toSorted());
  });

  it("emits a backend in every family and the common package whenever there is a frontend", () => {
    for (const family of PLUGIN_FAMILIES) {
      expect(family.packageTypes).toContain("backend");
      if (family.packageTypes.includes("frontend")) {
        expect(family.packageTypes).toEqual(["common", "backend", "frontend"]);
      }
    }
  });

  it("depends on published platform packages, never on a host's -backend implementation but the one without a contract package", () => {
    const platform = repoWorkspacePackages();
    for (const family of PLUGIN_FAMILIES) {
      for (const [type, dependencies] of Object.entries(family.dependencies)) {
        for (const name of dependencies?.host ?? []) {
          const dir = platform.get(name);
          expect(dir).toBeDefined();
          const manifest = JSON.parse(
            fs.readFileSync(path.join(dir!, "package.json"), "utf8"),
          ) as { private?: boolean };
          expect(manifest.private).not.toBe(true);
          if (/-backend$/.test(name)) {
            // `integration-backend` has no `-backend-api` yet (see families.ts).
            expect([family.id, type, name]).toEqual([
              "integration-provider",
              "backend",
              "@checkstack/integration-backend",
            ]);
          }
        }
      }
      // The package that exports the extension point is a dependency of the backend.
      const backendHosts = family.dependencies.backend?.host ?? [];
      const foundation = ["@checkstack/backend-api"];
      expect(
        [...backendHosts, ...foundation].includes(family.extensionPoint.package),
      ).toBe(true);
    }
  });

  it("names the real extension point: the export exists in its package under the declared id", async () => {
    const platform = repoWorkspacePackages();
    for (const family of PLUGIN_FAMILIES) {
      const dir = platform.get(family.extensionPoint.package);
      expect(dir).toBeDefined();
      const module: Record<string, unknown> = await import(
        path.join(dir!, "src", "index.ts")
      );
      const ref = module[family.extensionPoint.export];
      expect(
        ref !== null && typeof ref === "object" && "id" in ref ? ref.id : undefined,
      ).toBe(family.extensionPoint.id);
    }
  });

  it("names a real first-party plugin each template is modeled on", () => {
    for (const family of PLUGIN_FAMILIES) {
      const first = family.modeledOn.split(" ")[0]!;
      expect(fs.existsSync(path.join(REPO_ROOT, first))).toBe(true);
    }
  });
});

describe("family naming", () => {
  const notification = getFamily({ id: "notification-channel" });

  it("adds the prefix, keeps an already prefixed name and finds the local name again", () => {
    expect(familyBaseName({ family: notification, name: "acme" })).toBe(
      "notification-acme",
    );
    expect(
      familyBaseName({ family: notification, name: "notification-acme" }),
    ).toBe("notification-acme");
    expect(
      familyLocalName({ family: notification, baseName: "notification-acme" }),
    ).toBe("acme");
  });

  it("rejects a name that makes an invalid plugin id", () => {
    expect(() =>
      familyBaseName({ family: notification, name: "a".repeat(70) }),
    ).toThrow("not a valid plugin id");
  });

  it("rejects an unknown family and lists the valid ones", () => {
    expect(() => getFamily({ id: "nope" })).toThrow(
      "Valid families: healthcheck-strategy",
    );
  });

  it("describes each family on one line for the CLIs", () => {
    const lines = describeFamilies();
    expect(lines).toHaveLength(PLUGIN_FAMILIES.length);
    expect(lines[0]).toContain("healthcheck-strategy");
    expect(lines[0]).toContain("Health-check strategy");
  });
});

describe("the family table of the docs", () => {
  const page = fs.readFileSync(DOCS_PAGE, "utf8");

  /** `| \`id\` | \`prefix\` | a, b | \`export\` | \`package\` |` -> cells. */
  const rows = page
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim().replaceAll("`", "")),
    );

  it("has one row per registered family and no other", () => {
    expect(rows.map((row) => row[0]).toSorted()).toEqual([...FAMILY_IDS].toSorted());
  });

  it("states each family's prefix, packages, extension point and package like the registry", () => {
    for (const family of PLUGIN_FAMILIES) {
      const row = rows.find((candidate) => candidate[0] === family.id)!;
      expect(row.slice(1)).toEqual([
        family.namePrefix,
        family.packageTypes.join(", "),
        family.extensionPoint.export,
        family.extensionPoint.package,
      ]);
    }
  });

  it("uses no em-dash and carries the Starlight frontmatter", () => {
    expect(page).not.toContain("—");
    expect(page).toMatch(/^---\ntitle: ".+"\ndescription: ".+"/);
    const description = /description: "(.+)"/.exec(page)![1]!;
    expect(description.length).toBeLessThan(160);
    expect(page).not.toMatch(/^# /m);
  });
});
