/**
 * Guard (UX critic L5): sign-in, sign-up and onboarding pages
 * (`chrome: "minimal"`) render in the minimal layout, never inside the app
 * shell with its sidebar, search and freshness line.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const source = readFileSync(path.join(import.meta.dir, "App.tsx"), "utf8");

describe("minimal chrome", () => {
  it("keeps minimal routes out of the app shell", () => {
    expect(source).toMatch(
      /shellRoutes = allRoutes\.filter\(\s*\(r\) => r\.chrome !== "none" && r\.chrome !== "minimal"/,
    );
    expect(source).toContain(
      'minimalRoutes = allRoutes.filter((r) => r.chrome === "minimal")',
    );
    expect(source).toMatch(/<Route element={<MinimalLayout \/>}>\s*{minimalRoutes\.map/);
  });

  it("gives the minimal layout no sidebar, top bar or search", () => {
    const layout = source.slice(
      source.indexOf("function MinimalLayout"),
      source.indexOf("function SettingsShellHost"),
    );
    for (const part of ["<Sidebar", "<TopBar", "<AnnouncementBanner"]) {
      expect(layout).not.toContain(part);
    }
    expect(layout).toContain("id={MAIN_CONTENT_ID}");
  });
});
