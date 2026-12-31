import { describe, expect, it } from "bun:test";
import { auditLayering } from "./layering";

const dirs = {
  common: "src/common",
  backend: "src/backend",
  frontend: "src/frontend",
} as const;

describe("auditLayering", () => {
  it("accepts backend and frontend importing common", () => {
    expect(
      auditLayering({
        dirs,
        files: [
          { path: "src/backend/router.ts", source: 'import { c } from "../common";' },
          {
            path: "src/frontend/components/Page.tsx",
            source: 'import { c } from "../../common";',
          },
          { path: "src/common/index.ts", source: 'export * from "./schemas";' },
        ],
      }),
    ).toEqual([]);
  });

  it("flags common importing a sibling part", () => {
    const findings = auditLayering({
      dirs,
      files: [
        { path: "src/common/a.ts", source: 'import { x } from "../backend/service";' },
        { path: "src/common/b.ts", source: 'export * from "../frontend";' },
      ],
    });
    expect(findings).toHaveLength(2);
    expect(findings.every((f) => f.check === "layering")).toBe(true);
    expect(findings[0]!.message).toContain("src/common/a.ts");
  });

  it("flags the frontend importing the backend and the backend importing the frontend", () => {
    const findings = auditLayering({
      dirs,
      files: [
        { path: "src/frontend/api.ts", source: 'import("../backend/schema");' },
        { path: "src/backend/index.ts", source: 'import x from "../frontend/index";' },
      ],
    });
    expect(findings).toHaveLength(2);
    expect(findings[0]!.message).toContain("browser");
  });

  it("ignores package imports and files outside the parts", () => {
    expect(
      auditLayering({
        dirs,
        files: [
          { path: "src/frontend/a.ts", source: 'import x from "@acme/backend";' },
          { path: "scripts/tool.ts", source: 'import x from "../src/backend/a";' },
        ],
      }),
    ).toEqual([]);
  });
});
