import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Guard: an overlay closes itself when the app goes to another page. The rule
 * lives in the three overlay roots of `@checkstack/ui` (`Sheet`, `Dialog`,
 * `Popover`, see `closeOnNavigate.tsx`), so an overlay built any other way
 * stays open over the new page (the notification bell on a phone did). This
 * fails on a second overlay library or primitive, and on a hand-rolled layer
 * that nobody has looked at.
 */
const ROOT = path.join(import.meta.dir, "..");

const ROOTS = ["Sheet", "Dialog", "Popover"].map((name) => `core/ui/src/components/${name}.tsx`);

/** Files that may import an overlay primitive, and why. */
const PRIMITIVE_IMPORTERS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(ROOTS.map((file) => [file, "an overlay root"])),
  "core/ui/src/components/ModalScrim.tsx": "the scrim only; it holds no open state",
  "core/ui/src/components/DateTimePicker.tsx": "trigger and content under the kit's Popover root",
};

/** Hand-rolled layers, each checked against the bug. */
const HAND_ROLLED: Readonly<Record<string, string>> = {
  "core/ui/src/components/step-editor/StepPanel.tsx": "part of an editor page; unmounts with it",
  "core/tips-frontend/src/tour/TourHighlight.tsx": "a ring that takes no input",
  "core/healthcheck-frontend/src/components/assignments/KeptMounted.tsx": "a portal inside the page",
  "core/healthcheck-frontend/src/components/editor/TestPanel.tsx": "part of an editor page; unmounts with it",
  "core/frontend/src/App.tsx": "the backdrop behind the phone's notch",
  "core/frontend/src/components/ConnectionNotice.tsx": "a notice that takes no input",
};

const PRIMITIVE_IMPORT =
  /from\s+["'](?:@radix-ui\/react-(?:dialog|popover|alert-dialog|dropdown-menu|context-menu|hover-card)|vaul|cmdk|@headlessui\/react)["']/;

const HAND_ROLLED_LAYER = /createPortal\(|fixed inset-(?:0|x-0)\b|role="(?:dialog|alertdialog)"|aria-modal/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (entry.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(entry)) out.push(full);
  }
  return out;
}

const files = ["core", "plugins"].flatMap((workspace) =>
  readdirSync(path.join(ROOT, workspace)).flatMap((pkg) => {
    const src = path.join(ROOT, workspace, pkg, "src");
    try {
      return sourceFiles(src);
    } catch {
      return [];
    }
  }),
);

const offenders = (pattern: RegExp, allowed: Readonly<Record<string, string>>): string[] =>
  files
    .filter((file) => pattern.test(readFileSync(file, "utf8")))
    .map((file) => path.relative(ROOT, file))
    .filter((file) => !(file in allowed));

describe("overlays close when the app navigates", () => {
  it("scans the frontend sources", () => {
    expect(files.length).toBeGreaterThan(500);
  });

  it("builds every overlay root with the close-on-navigate state", () => {
    for (const file of ROOTS) {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      expect(source).toContain("useClosingOverlayRoot(");
      expect(source).toContain("useOverlayContentNavigation(");
      // A root handed straight to the library would skip the rule.
      expect(source).not.toMatch(/=\s*\w+Primitive\.Root\s*;/);
    }
    const picker = readFileSync(path.join(ROOT, "core/ui/src/components/DateTimePicker.tsx"), "utf8");
    expect(picker).not.toContain("<Popover.Root");
  });

  it("imports an overlay primitive only in the kit's roots", () => {
    expect(offenders(PRIMITIVE_IMPORT, PRIMITIVE_IMPORTERS)).toEqual([]);
  });

  it("has no unreviewed hand-rolled layer: use Sheet, Dialog or Popover", () => {
    // The roots' own content elements are fixed layers.
    expect(offenders(HAND_ROLLED_LAYER, { ...HAND_ROLLED, ...PRIMITIVE_IMPORTERS })).toEqual([]);
  });
});
