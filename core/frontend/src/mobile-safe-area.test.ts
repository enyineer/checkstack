/**
 * Guard: the shell reaches under the system bars (`viewport-fit=cover`) and
 * pads every full-height shell by the safe-area insets, so the bottom of a
 * page clears the gesture bar and a notch never covers the header. The insets
 * are 0 on desktop, where the layout is unchanged. The height itself
 * (`h-dvh`, never `h-screen`) is guarded repo-wide by
 * `scripts/viewport-units.test.ts`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (file: string): string =>
  readFileSync(path.join(import.meta.dir, file), "utf8");

describe("mobile safe areas", () => {
  it("index.html opts into viewport-fit=cover", () => {
    const html = read("../index.html");
    const meta = html.match(/<meta name="viewport" content="([^"]*)"/);
    expect(meta?.[1]).toContain("viewport-fit=cover");
    expect(meta?.[1]).toContain("width=device-width");
  });

  it("the scrolling content of every shell ends in a safe-area spacer", () => {
    for (const file of ["App.tsx", "shell/KioskLayout.tsx"]) {
      const source = read(file);
      expect(source).toContain('data-testid="shell-end-spacer"');
      expect(source).toContain("env(safe-area-inset-bottom)");
    }
    // The shell's own spacer also keeps a 1rem gap below the last row.
    expect(read("App.tsx")).toContain("h-[calc(1rem+env(safe-area-inset-bottom))] shrink-0");
  });

  it("every shell pads the top and sides by the insets exactly once", () => {
    const shellClasses = ({ file, marker }: { file: string; marker: RegExp }): string[] =>
      [...read(file).matchAll(/"([^"]*)"/g)]
        .map((match) => match[1] ?? "")
        .filter((classes) => marker.test(classes));
    // The authenticated and minimal shells pad the top inset on the ROOT at
    // every width: banners above the top bar clear the notch, and the top bar
    // itself carries no inset padding (that was a double inset).
    const app = shellClasses({ file: "App.tsx", marker: /\bmin-h-dvh\b.*\blg:h-dvh\b/ });
    expect(app.length).toBe(2);
    for (const classes of app) {
      expect(classes).toContain("pt-[env(safe-area-inset-top)]");
      expect(classes).toContain("pl-[env(safe-area-inset-left)]");
      expect(classes).toContain("pr-[env(safe-area-inset-right)]");
    }
    const header = read("shell/TopBar.tsx").match(/<header[^>]*className="([^"]*)"/s)?.[1] ?? "";
    expect(header).not.toContain("pt-[env(safe-area-inset-top)]");
    // The pinned bar sticks BELOW the inset, and a fixed backdrop fills the
    // notch strip above it so scrolled content never shows there.
    expect(header).toContain("max-lg:top-[env(safe-area-inset-top)]");
    expect(read("App.tsx")).toContain('data-testid="shell-inset-backdrop"');
    // The kiosk wall stays a fixed frame padded on every side at every width.
    const kiosk = shellClasses({ file: "shell/KioskLayout.tsx", marker: /\bh-dvh\b.*overflow-hidden/ });
    expect(kiosk.length).toBeGreaterThan(0);
    for (const classes of kiosk) {
      expect(classes).toContain("pt-[env(safe-area-inset-top)]");
      expect(classes).toContain("pl-[env(safe-area-inset-left)]");
      expect(classes).toContain("pr-[env(safe-area-inset-right)]");
    }
  });

  it("the editor save bar pads its bottom by the inset, so it clears the gesture bar when pinned", () => {
    const source = readFileSync(
      path.join(import.meta.dir, "../../ui/src/components/EditorPage/EditorPage.tsx"),
      "utf8",
    );
    expect(source).toContain("pb-[calc(0.75rem+env(safe-area-inset-bottom))]");
    expect(source).toContain("pb-[calc(0.5rem+env(safe-area-inset-bottom))]");
  });

  it("the boot loader pads by the same insets as the shell", () => {
    const css = read("boot/boot-shell.ts");
    expect(css).toContain(
      "padding:env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left)",
    );
  });
});
