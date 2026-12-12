import { describe, it, expect } from "bun:test";
import { installPackageMetadataSchema } from "./plugin-metadata";
import {
  PLUGIN_PART_SOURCES,
  backendEntryFile,
  backendModuleSpecifier,
  exportTarget,
  frontendEntryFile,
  hasBackendPart,
  hasFrontendPart,
  hostEnginesRange,
  isFirstPartyPackage,
} from "./plugin-package";

const base = {
  name: "@acme/widget",
  version: "1.0.0",
  description: "Widget",
  author: "Acme",
  license: "MIT",
};

const exportsMap = {
  "./common": { import: "./src/common/index.ts" },
  "./backend": { import: "./src/backend/index.ts" },
  "./frontend": "./src/frontend/index.tsx",
};

describe("exportTarget", () => {
  it("reads the string and the condition form", () => {
    expect(exportTarget({ exports: exportsMap, subpath: "./backend" })).toBe(
      "./src/backend/index.ts",
    );
    expect(exportTarget({ exports: exportsMap, subpath: "./frontend" })).toBe(
      "./src/frontend/index.tsx",
    );
  });

  it("is undefined for a missing subpath or a non-map exports field", () => {
    expect(exportTarget({ exports: exportsMap, subpath: "./nope" })).toBeUndefined();
    expect(exportTarget({ exports: "./x.ts", subpath: "." })).toBeUndefined();
    expect(exportTarget({ exports: undefined, subpath: "." })).toBeUndefined();
  });
});

describe("single-package install metadata", () => {
  it("accepts a plugin package with the three entry points", () => {
    const result = installPackageMetadataSchema.safeParse({
      ...base,
      exports: exportsMap,
      checkstack: { type: "plugin" },
    });
    expect(result.success).toBe(true);
  });

  it("names every entry point a plugin package forgot", () => {
    const result = installPackageMetadataSchema.safeParse({
      ...base,
      exports: { "./common": "./src/common/index.ts" },
      checkstack: { type: "plugin" },
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path.join(".")) ?? [];
    expect(paths.toSorted()).toEqual(["exports../backend", "exports../frontend"]);
  });

  it("rejects a plugin package that lists bundle siblings", () => {
    const result = installPackageMetadataSchema.safeParse({
      ...base,
      exports: exportsMap,
      checkstack: { type: "plugin", bundle: ["@acme/other"] },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["checkstack", "bundle"]);
  });

  it("keeps validating the three-package form unchanged", () => {
    for (const type of ["backend", "frontend", "common"] as const) {
      expect(
        installPackageMetadataSchema.safeParse({
          ...base,
          checkstack: { type },
        }).success,
      ).toBe(true);
    }
    expect(
      installPackageMetadataSchema.safeParse({
        ...base,
        checkstack: { type: "backend", bundle: ["@acme/widget-common"] },
      }).success,
    ).toBe(true);
  });
});

describe("loader split", () => {
  it("imports ./backend of a plugin package and the package itself otherwise", () => {
    expect(backendModuleSpecifier({ packageName: "@acme/widget", type: "plugin" })).toBe(
      "@acme/widget/backend",
    );
    expect(
      backendModuleSpecifier({ packageName: "@acme/widget-backend", type: "backend" }),
    ).toBe("@acme/widget-backend");
  });

  it("finds the backend and frontend files of each layout", () => {
    const single = { exports: exportsMap, checkstack: { type: "plugin" } };
    expect(backendEntryFile({ pkg: single })).toBe("./src/backend/index.ts");
    expect(frontendEntryFile({ pkg: single })).toBe("./src/frontend/index.tsx");
    const backend = { main: "src/index.ts", checkstack: { type: "backend" } };
    expect(backendEntryFile({ pkg: backend })).toBe("src/index.ts");
    const frontend = {
      exports: { ".": { import: "./src/index.tsx" } },
      checkstack: { type: "frontend" },
    };
    expect(frontendEntryFile({ pkg: frontend })).toBe("./src/index.tsx");
  });

  it("knows which types serve a backend and a frontend", () => {
    expect(hasBackendPart({ type: "plugin" })).toBe(true);
    expect(hasBackendPart({ type: "backend" })).toBe(true);
    expect(hasBackendPart({ type: "frontend" })).toBe(false);
    expect(hasFrontendPart({ type: "plugin" })).toBe(true);
    expect(hasFrontendPart({ type: "frontend" })).toBe(true);
    expect(hasFrontendPart({ type: "common" })).toBe(false);
  });

  it("lays the sources out under src/<part>", () => {
    expect(PLUGIN_PART_SOURCES.backend).toBe("src/backend/index.ts");
  });
});

describe("checkstack.engines", () => {
  const parse = (engines: unknown) =>
    installPackageMetadataSchema.safeParse({
      ...base,
      checkstack: { type: "backend", engines },
    });

  it("accepts a semver range and leaves the field optional", () => {
    for (const engines of ["^1.0.0", ">=1.2.0 <2.0.0", "1.x || 2.x", "~1.4"]) {
      expect(parse(engines).success).toBe(true);
    }
    expect(parse(undefined).success).toBe(true);
  });

  it("rejects an empty or non-range value", () => {
    for (const engines of ["", "  ", "latest!", "^1.0.0; rm -rf", 1]) {
      expect(parse(engines).success).toBe(false);
    }
  });
});

describe("hostEnginesRange", () => {
  it("is the caret of the host major", () => {
    expect(hostEnginesRange({ hostVersion: "1.0.0" })).toBe("^1.0.0");
    expect(hostEnginesRange({ hostVersion: "2.7.3" })).toBe("^2.0.0");
  });

  it("counts a prerelease as its release", () => {
    expect(hostEnginesRange({ hostVersion: "1.0.0-rc.2" })).toBe("^1.0.0");
  });

  it("pins the minor before 1.0, where a caret does", () => {
    expect(hostEnginesRange({ hostVersion: "0.149.0" })).toBe("^0.149.0");
  });

  it("refuses a version it cannot read", () => {
    expect(() => hostEnginesRange({ hostVersion: "latest" })).toThrow();
  });
});

describe("isFirstPartyPackage", () => {
  it("is the @checkstack scope only", () => {
    expect(isFirstPartyPackage({ name: "@checkstack/catalog-backend" })).toBe(true);
    expect(isFirstPartyPackage({ name: "@acme/widget-backend" })).toBe(false);
    expect(isFirstPartyPackage({ name: "checkstack-widget" })).toBe(false);
  });
});
