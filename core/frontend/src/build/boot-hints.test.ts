import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ADMIN_HINTS_END,
  ADMIN_HINTS_START,
  adminHintsBlock,
  adminPreloadFiles,
  stripAdminHints,
} from "./boot-hints";
import { copyIndexToPublic } from "./emit-public-html";

const chunks = [
  { fileName: "assets/index.js", imports: ["assets/react.js"], isEntry: true },
  { fileName: "assets/react.js", imports: [] },
  {
    fileName: "assets/App.js",
    imports: ["assets/react.js", "assets/ui.js"],
    facadeModuleId: "/repo/core/frontend/src/App.tsx",
  },
  { fileName: "assets/ui.js", imports: ["assets/util.js"] },
  { fileName: "assets/util.js", imports: [] },
  { fileName: "assets/plugin-x.js", imports: ["assets/util.js"] },
];

describe("adminPreloadFiles", () => {
  it("is the App static closure minus the entry closure, never plugin chunks", () => {
    expect(adminPreloadFiles({ chunks })).toEqual([
      "assets/App.js",
      "assets/ui.js",
      "assets/util.js",
    ]);
  });
  it("is empty when the bundle has no App chunk", () => {
    expect(adminPreloadFiles({ chunks: chunks.filter((c) => c.fileName !== "assets/App.js") })).toEqual([]);
  });
});

describe("admin hints block", () => {
  const block = adminHintsBlock({ files: ["assets/App.js"], base: "/" });
  it("contains the session prefetch script and the preloads, between markers", () => {
    expect(block.startsWith(ADMIN_HINTS_START)).toBe(true);
    expect(block.endsWith(ADMIN_HINTS_END)).toBe(true);
    expect(block).toContain("/api/auth/get-session");
    expect(block).toContain('<link rel="modulepreload" crossorigin href="/assets/App.js">');
  });
  it("is stripped from public.html but index.html keeps it", () => {
    const html = `<html><body><div id=root></div>\n${block}\n</body></html>`;
    const stripped = stripAdminHints({ html });
    expect(stripped).not.toContain("get-session");
    expect(stripped).not.toContain("modulepreload");
    expect(stripped).toContain("<div id=root></div>");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "boot-hints-"));
    fs.writeFileSync(path.join(dir, "index.html"), html);
    copyIndexToPublic(dir);
    expect(fs.readFileSync(path.join(dir, "public.html"), "utf8")).toBe(stripped);
    expect(fs.readFileSync(path.join(dir, "index.html"), "utf8")).toContain("get-session");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
