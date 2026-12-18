import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { RESERVED_MOUNT_NOUNS } from "../core/common/src/ia.ts";
import {
  findHardCodedPaths,
  isScannedFile,
  type HardCodedPathFinding,
} from "./hard-coded-app-paths.logic.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const MOUNTS = [...RESERVED_MOUNT_NOUNS];

describe("findHardCodedPaths", () => {
  const scan = (source: string) =>
    findHardCodedPaths({ file: "x.ts", source, mounts: MOUNTS });

  it("flags a literal app path", () => {
    expect(scan('const ABOUT = "/settings/about";')).toHaveLength(1);
    expect(scan("navigate(`/settings/${pageId}`)")).toHaveLength(1);
    expect(scan('const P = "/dashboards/explore";')).toHaveLength(1);
    expect(scan('href: "/incidents"')).toHaveLength(1);
  });

  it("flags a hand-built system filter", () => {
    const findings = scan("href: `${base}?system=${id}`");
    expect(findings.map((finding) => finding.kind)).toEqual(["system-filter"]);
  });

  it("ignores comments, API paths and look-alike prefixes", () => {
    expect(scan(" * Lives at `/settings/about`.")).toEqual([]);
    expect(scan("// see /incidents")).toEqual([]);
    expect(scan('fetch("/api/incident/list")')).toEqual([]);
    expect(scan('const x = "/settingsFoo";')).toEqual([]);
    expect(scan("resolveRoute(incidentRoutes.routes.overview)")).toEqual([]);
  });

  it("does not scan route declarations, tests or generated files", () => {
    expect(isScannedFile({ file: "core/foo-common/src/routes.ts" })).toBe(false);
    expect(isScannedFile({ file: "core/foo-common/src/settings.ts" })).toBe(false);
    expect(isScannedFile({ file: "core/foo/src/a.test.ts" })).toBe(false);
    expect(isScannedFile({ file: "core/foo/src/generated/x.ts" })).toBe(false);
    expect(isScannedFile({ file: "core/foo-frontend/src/Page.tsx" })).toBe(true);
  });
});

describe("no hard-coded app paths in plugin source (ia-placement rule 7)", () => {
  it("every app path is built from route data", () => {
    const findings: HardCodedPathFinding[] = [];
    for (const pattern of [
      "core/*-frontend/src/**/*.{ts,tsx}",
      "core/*-common/src/**/*.{ts,tsx}",
      "core/*-backend/src/**/*.{ts,tsx}",
      "core/frontend/src/**/*.{ts,tsx}",
      "plugins/*/src/**/*.{ts,tsx}",
    ]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (!isScannedFile({ file })) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        findings.push(...findHardCodedPaths({ file, source, mounts: MOUNTS }));
      }
    }
    const report = findings.map(
      (finding) =>
        `${finding.file}:${finding.line} [${finding.kind}] ${finding.text}`,
    );
    expect(report).toEqual([]);
  });
});
