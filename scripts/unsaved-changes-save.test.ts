/**
 * Guard (UX re-check N2): an editor that installs the discard guard
 * (`useUnsavedChangesGuard`) and saves through a mutation must tell the guard
 * when the save succeeded (`guard.markSaved()`). Otherwise the navigation to
 * the new object (or the close) in that `onSuccess` happens while the form is
 * still dirty, the guard holds it behind "Discard changes?", and "Keep
 * editing" leaves a stale form for an object that already exists.
 *
 * Checked over every non-test frontend source in `core/` and `plugins/`:
 * - the guard's return value is kept (`const guard = useUnsavedChangesGuard(`),
 *   so `markSaved` is reachable;
 * - a module with the guard and a mutation `onSuccess` calls `.markSaved()`
 *   in every such `onSuccess` of a save/create/update mutation;
 * - a module with the guard that goes back in history (`navigate(-1)`) asks
 *   `guard.confirmDiscard()` first, since the blocker misses a history POP.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated" || entry === ".tsbuild") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.(test|stories)\./.test(entry)) out.push(full);
  }
  return out;
}

const sources = ["core", "plugins"]
  .flatMap((group) =>
    readdirSync(path.join(ROOT, group))
      .filter((name) => name.endsWith("-frontend"))
      .flatMap((name) => {
        const dir = path.join(ROOT, group, name, "src");
        try {
          return statSync(dir).isDirectory() ? listSources(dir) : [];
        } catch {
          return [];
        }
      }),
  )
  .map((file) => ({ rel: path.relative(ROOT, file), text: readFileSync(file, "utf8") }))
  .filter(({ text }) => text.includes("useUnsavedChangesGuard("));

/** The balanced `{...}` body starting at `start` (a `{`). */
function block({ text, start }: { text: string; start: number }): string {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === "{") depth++;
    else if (text[index] === "}") {
      depth--;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return text.slice(start);
}

/** `<client>.(create|update|save)X.use(Gated)Mutation({ ... onSuccess ... })` */
function saveMutationSuccessBodies({ text }: { text: string }): Array<{ name: string; body: string }> {
  const found: Array<{ name: string; body: string }> = [];
  for (const match of text.matchAll(
    /\.((?:create|update|save)\w*)\.use(?:Gated)?Mutation\(\s*\{/g,
  )) {
    const options = block({ text, start: match.index + match[0].length - 1 });
    const success = /onSuccess:\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{/.exec(options);
    if (!success) continue;
    found.push({
      name: match[1],
      body: block({ text: options, start: success.index + success[0].length - 1 }),
    });
  }
  return found;
}

/**
 * Pages that stay open after a save. Marking the save there would also stop the
 * question for edits made later, so they clear only the edits that were sent.
 */
const STAYS_OPEN = new Set(["core/catalog-frontend/src/components/system-hub/SystemSettingsTab.tsx"]);

describe("unsaved-changes guard after a save", () => {
  it("finds the guarded editors (the guard is wired up)", () => {
    const files = sources.map(({ rel }) => rel);
    expect(files).toContain("core/incident-frontend/src/pages/IncidentEditorPage.tsx");
    expect(files).toContain("core/maintenance-frontend/src/pages/MaintenanceEditorPage.tsx");
  });

  it("keeps the guard so the editor can mark a save", () => {
    const offenders = sources
      .filter(
        ({ rel, text }) =>
          !STAYS_OPEN.has(rel) &&
          text.match(/useUnsavedChangesGuard\(/g)?.length !==
          text.match(/const \w+ = useUnsavedChangesGuard\(/g)?.length,
      )
      .map(({ rel }) => `${rel}: keep the result, const guard = useUnsavedChangesGuard(...)`);
    expect(offenders).toEqual([]);
  });

  it("lists only pages that stay open and never mark a save", () => {
    for (const rel of STAYS_OPEN) {
      const text = sources.find((source) => source.rel === rel)?.text;
      expect(text, rel).toContain("useUnsavedChangesGuard(");
      expect(text, rel).not.toContain("markSaved(");
    }
  });

  // The guard's navigation blocker does not see a history POP, so an editor
  // whose Cancel goes back (`navigate(-1)`) dropped unsaved changes without
  // asking (the incident editor shipped this way). It must ask itself first.
  it("asks before going back in history from a guarded editor", () => {
    const offenders = sources
      .filter(({ text }) => /navigate\(\s*-1\s*\)/.test(text) && !/\.confirmDiscard\(\)/.test(text))
      .map(({ rel }) => `${rel}: call await guard.confirmDiscard() before navigate(-1)`);
    expect(offenders).toEqual([]);
  });

  it("marks every successful save/create/update as saved", () => {
    const offenders = sources.flatMap(({ rel, text }) =>
      saveMutationSuccessBodies({ text })
        .filter(({ body }) => !/\.markSaved\(\)/.test(body))
        .map(({ name }) => `${rel}: ${name} onSuccess must call guard.markSaved()`),
    );
    expect(offenders).toEqual([]);
  });
});
