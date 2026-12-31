import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FEDERATION_SHARED } from "@checkstack/frontend-api/host/federation-shared";
import {
  auditCompatibility,
  auditHostSharedDeps,
  auditRemoteNames,
  auditSharedDeps,
  readHostRelease,
} from "./compat";

const tmp: string[] = [];
afterEach(() => {
  for (const dir of tmp.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-compat-"));
  tmp.push(dir);
  return dir;
}

const third = (checkstack: Record<string, unknown>) => ({
  name: "@acme/widget",
  checkstack: { type: "backend", apiVersion: 1, ...checkstack },
});

describe("compatibility", () => {
  it("passes a bounded range that includes the host release", () => {
    expect(
      auditCompatibility({ pkg: third({ engines: "^1.0.0" }), hostRelease: "1.4.2" }),
    ).toEqual([]);
    expect(
      auditCompatibility({
        pkg: third({ engines: ">=1.2.0 <2.0.0" }),
        hostRelease: "1.5.0-rc.2",
      }),
    ).toEqual([]);
  });

  it("passes when the host release is unknown (only the range itself is judged)", () => {
    expect(auditCompatibility({ pkg: third({ engines: "^3.0.0" }) })).toEqual([]);
  });

  it("flags a third-party package without engines, with the fix", () => {
    const [finding] = auditCompatibility({ pkg: third({}), hostRelease: "1.4.2" });
    expect(finding?.check).toBe("compatibility");
    expect(finding?.message).toContain("checkstack.engines is missing");
    expect(finding?.message).toContain('"engines": "^1.0.0"');
  });

  it("does not ask a first-party @checkstack package for engines", () => {
    expect(
      auditCompatibility({
        pkg: { name: "@checkstack/catalog-backend", checkstack: { type: "backend" } },
        hostRelease: "1.4.2",
      }),
    ).toEqual([]);
  });

  it("flags an invalid range", () => {
    const [finding] = auditCompatibility({ pkg: third({ engines: "not a range" }) });
    expect(finding?.message).toContain("not a valid semver range");
  });

  it("flags a range with no upper bound", () => {
    for (const engines of [">=1.0.0", "*", "1.x || >=2"]) {
      const [finding] = auditCompatibility({ pkg: third({ engines }) });
      expect(finding?.message).toContain("no upper bound");
    }
  });

  it("flags a range that excludes the host release the dependencies belong to", () => {
    const [finding] = auditCompatibility({
      pkg: third({ engines: "^2.0.0" }),
      hostRelease: "1.4.2",
    });
    expect(finding?.message).toContain('"^2.0.0" excludes Checkstack 1.4.2');
    expect(finding?.message).toContain('Set engines to "^1.0.0"');
  });

  it("judges a pre-1.0 host by its minor, as a caret does", () => {
    expect(
      auditCompatibility({ pkg: third({ engines: "^0.149.0" }), hostRelease: "0.149.0" }),
    ).toEqual([]);
    expect(
      auditCompatibility({ pkg: third({ engines: "^1.0.0" }), hostRelease: "0.149.0" }),
    ).toHaveLength(1);
  });
});

describe("readHostRelease", () => {
  it("reads the release the installed @checkstack/backend shipped with", () => {
    const root = tmpDir();
    const generated = path.join(
      root,
      "node_modules/@checkstack/backend/src/generated",
    );
    fs.mkdirSync(generated, { recursive: true });
    fs.writeFileSync(
      path.join(generated, "release-version.ts"),
      'export const RELEASE_VERSION = "1.3.0";\n',
    );
    const plugin = path.join(root, "packages", "widget");
    fs.mkdirSync(plugin, { recursive: true });
    expect(readHostRelease({ dir: plugin })).toBe("1.3.0");
  });

  it("reads the release package inside the monorepo", () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, "core", "release"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "core", "release", "package.json"),
      JSON.stringify({ version: "2.1.0" }),
    );
    fs.mkdirSync(path.join(root, "plugins", "widget"), { recursive: true });
    expect(readHostRelease({ dir: path.join(root, "plugins", "widget") })).toBe(
      "2.1.0",
    );
  });
});

/** What every frontend declares because the host shares it. */
const SHARED = {
  react: "^19.2.0",
  "react-dom": "^19.2.0",
  "react-router": "^8.5.1",
  "@tanstack/react-query": "^5.100.14",
};

const frontend = ({
  dependencies = {},
  ...extra
}: Record<string, unknown> & { dependencies?: Record<string, string> }) => ({
  name: "@acme/widget-frontend",
  checkstack: { type: "frontend", engines: "^1.0.0" },
  dependencies: { ...SHARED, ...dependencies },
  ...extra,
});

describe("shared-deps", () => {
  it("passes ranges that overlap what the host shares and a federation vite config", () => {
    expect(
      auditSharedDeps({
        pkg: frontend({
          dependencies: {
            react: "^19.1.0",
            "react-dom": "^19.0.0",
            "react-router": "^8.5.1",
            "@tanstack/react-query": "^5.100.14",
            "@checkstack/frontend-api": "workspace:*",
          },
        }),
        viteConfig: "export default defineFederationRemote();",
      }),
    ).toEqual([]);
  });

  it("asks for a shared library the frontend does not declare, which its build needs", () => {
    const { "@tanstack/react-query": _query, ...rest } = SHARED;
    const findings = auditSharedDeps({
      pkg: { ...frontend({}), dependencies: rest },
    });
    expect(findings.map(({ message }) => message)).toEqual([
      expect.stringContaining('Add to the dependencies: "@tanstack/react-query": "^5.0.0".'),
    ]);
  });

  it("flags a singleton range the host cannot satisfy, naming the section and the fix", () => {
    const [finding] = auditSharedDeps({
      pkg: frontend({
        dependencies: { react: "^18.0.0" },
      }),
    });
    expect(finding?.check).toBe("shared-deps");
    expect(finding?.message).toContain('dependencies.react "^18.0.0"');
    expect(finding?.message).toContain(String(FEDERATION_SHARED.react?.requiredVersion));
    expect(finding?.message).toContain('Set it to "^19.0.0"');
  });

  it("checks devDependencies and peerDependencies too", () => {
    const findings = auditSharedDeps({
      pkg: frontend({
        devDependencies: { "react-router": "^7.0.0" },
        peerDependencies: { "@tanstack/react-query": "^4.0.0" },
      }),
    });
    expect(findings.map((finding) => finding.message).join("\n")).toContain(
      "devDependencies.react-router",
    );
    expect(findings.map((finding) => finding.message).join("\n")).toContain(
      "peerDependencies.@tanstack/react-query",
    );
  });

  it("flags an invalid range", () => {
    const [finding] = auditSharedDeps({
      pkg: frontend({ dependencies: { react: "banana" } }),
    });
    expect(finding?.message).toContain("not a valid semver range");
  });

  it("flags a vite config that bypasses defineFederationRemote", () => {
    const [finding] = auditSharedDeps({
      pkg: frontend({}),
      viteConfig: "export default {};",
    });
    expect(finding?.message).toContain("defineFederationRemote");
    expect(finding?.message).toContain("react");
  });

  it("does not look at a package without a frontend part", () => {
    expect(
      auditSharedDeps({
        pkg: {
          name: "@acme/widget-backend",
          checkstack: { type: "backend" },
          dependencies: { react: "^18.0.0" },
        },
        viteConfig: "export default {};",
      }),
    ).toEqual([]);
  });

  it("checks a single-package plugin, which has a frontend part", () => {
    expect(
      auditSharedDeps({
        pkg: {
          name: "@acme/widget",
          checkstack: { type: "plugin" },
          dependencies: { ...SHARED, react: "^18.0.0" },
        },
      }),
    ).toHaveLength(1);
  });

  it("reads the shared set it is given (the single source), not a list of its own", () => {
    expect(
      auditSharedDeps({
        pkg: frontend({ dependencies: { "left-pad": "^1.0.0" } }),
        shared: { "left-pad": { singleton: true, requiredVersion: "^2.0.0" } },
      }),
    ).toHaveLength(1);
  });
});

describe("apiVersion and unknown checkstack fields", () => {
  const audit = (checkstack: Record<string, unknown>) =>
    auditCompatibility({
      pkg: { name: "@acme/widget", checkstack: { type: "backend", engines: "^1.0.0", ...checkstack } },
      hostRelease: "1.4.2",
    }).map((finding) => finding.message);

  it("flags a third-party package that omits apiVersion, with the fix", () => {
    expect(audit({})[0]).toContain('"apiVersion": 1');
  });

  it("passes the host's own API version", () => {
    expect(audit({ apiVersion: 1 })).toEqual([]);
  });

  it("flags a newer API generation than the host serves and a malformed value", () => {
    expect(audit({ apiVersion: 2 })[0]).toContain("newer than the plugin API");
    expect(audit({ apiVersion: "1" })[0]).toContain("positive integer");
  });

  it("flags an unknown checkstack field (a typo the host would ignore)", () => {
    expect(audit({ apiVersion: 1, engine: "^1.0.0" })[0]).toContain("checkstack.engine is not a known field");
  });

  it("does not ask a first-party package for apiVersion", () => {
    expect(
      auditCompatibility({ pkg: { name: "@checkstack/x", checkstack: { type: "backend" } } }),
    ).toEqual([]);
  });
});

describe("host-shared dependencies (zod)", () => {
  it("flags a zod major the host does not run, in any dependency section", () => {
    const [finding] = auditHostSharedDeps({
      pkg: { name: "@acme/widget", dependencies: { zod: "^3.23.0" } },
    });
    expect(finding?.check).toBe("shared-deps");
    expect(finding?.message).toContain('dependencies.zod "^3.23.0" can never match');
    expect(finding?.message).toContain('Set it to "^4.2.1"');
    expect(
      auditHostSharedDeps({ pkg: { name: "x", peerDependencies: { zod: "^3.0.0" } } }),
    ).toHaveLength(1);
  });

  it("passes an overlapping range and ignores other dependencies and workspace ranges", () => {
    expect(
      auditHostSharedDeps({
        pkg: { name: "x", dependencies: { zod: "^4.0.0", lodash: "^1.0.0" }, devDependencies: { zod: "workspace:*" } },
      }),
    ).toEqual([]);
  });
});

describe("frontend remote name collisions", () => {
  it("flags two packages that derive the same remote name, naming both", () => {
    const findings = auditRemoteNames({
      frontendPackages: ["@acme/widget-frontend"],
      knownPackages: ["@acme-widget/frontend", "@acme/other-frontend"],
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.package).toBe("@acme/widget-frontend");
    expect(findings[0]?.message).toContain("acme_widget_frontend");
    expect(findings[0]?.message).toContain("@acme-widget/frontend");
  });

  it("passes distinct names and a package that only matches itself", () => {
    expect(
      auditRemoteNames({
        frontendPackages: ["@acme/widget-frontend"],
        knownPackages: ["@acme/widget-frontend", "@acme/other-frontend"],
      }),
    ).toEqual([]);
  });
});
