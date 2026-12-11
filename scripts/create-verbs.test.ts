/**
 * Guard (UX critic M16 / L3): the button that starts a create, the dialog it
 * opens and the dialog's submit use ONE verb. "Report incident" opening a
 * "Create incident" dialog with a "Create" button read as three actions.
 *
 * The verbs: "New <thing>" for things you build (health check, automation,
 * dashboard, status page, SLO, role, team, token; their submit says
 * "Create"), "Add" for inventory (system, group, environment, user), and the
 * domain verbs "Report incident" and "Schedule maintenance".
 *
 * Repo-wide (UX re-check L3): "Create ..." is a SUBMIT word only. It never
 * labels the button that opens a create flow (a button with a plus icon, an
 * empty state's call to action) and never titles the dialog or page it opens.
 */
import { Glob } from "bun";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

/** Every frontend source a user sees (no tests or stories). */
function frontendSources(): Array<{ file: string; source: string }> {
  const out: Array<{ file: string; source: string }> = [];
  for (const pattern of ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx", "core/ui/src/**/*.tsx"]) {
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      if (/\.(test|stories)\.tsx$/.test(file)) continue;
      out.push({ file, source: readFileSync(path.join(ROOT, file), "utf8") });
    }
  }
  return out;
}

const lineOf = (source: string, index: number) => source.slice(0, index).split("\n").length;

/** "Create <word>" as visible text (not "Created", not a code identifier). */
const CREATE_TEXT = /(?:^|[\s"'`>{?:])Create (?:your |a |an )?[a-z]/;

/** The label of every plus-icon button: the text after the icon. */
function plusButtonLabels(source: string): Array<{ index: number; label: string }> {
  const labels: Array<{ index: number; label: string }> = [];
  const icon = /<(?:Plus|PlusIcon|PlusCircle)\b[^>]*\/>/g;
  for (const match of source.matchAll(icon)) {
    const start = (match.index ?? 0) + match[0].length;
    const rest = source.slice(start);
    const end = rest.search(/<\/(?:Button|button|Link|DropdownMenuItem|a)>/);
    if (end === -1 || end > 400) continue;
    labels.push({ index: match.index ?? 0, label: rest.slice(0, end) });
  }
  return labels;
}

/** Page header actions (`actions={<Button>...</Button>}`): entry points too. */
function headerActionLabels(source: string): Array<{ index: number; label: string }> {
  const out: Array<{ index: number; label: string }> = [];
  for (const match of source.matchAll(/actions=\{\s*<Button\b[^>]*>([\s\S]{0,200}?)<\/Button>/g)) {
    out.push({ index: match.index ?? 0, label: match[1] ?? "" });
  }
  return out;
}

/** The text of every title: dialog, sheet, card and page headings, `title` props. */
function titles(source: string): Array<{ index: number; text: string }> {
  const out: Array<{ index: number; text: string }> = [];
  const tag = /<(DialogTitle|SheetTitle|CardTitle|AlertDialogTitle|h1|h2)\b[^>]*>([\s\S]{0,300}?)<\/\1>/g;
  for (const match of source.matchAll(tag)) {
    out.push({ index: match.index ?? 0, text: match[2] ?? "" });
  }
  const prop = /\btitle(?:=|:\s*|\s*=\s*\n?\s*)(?:\{[^}\n]{0,160}\}|"[^"\n]*"|[^;\n]*;)/g;
  for (const match of source.matchAll(prop)) {
    out.push({ index: match.index ?? 0, text: match[0] });
  }
  return out;
}
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const FLOWS: ReadonlyArray<{ verb: string; files: string[]; never: RegExp }> = [
  {
    verb: "Report incident",
    files: [
      "core/incident-frontend/src/pages/IncidentsPage.tsx",
      "core/incident-frontend/src/components/IncidentEditor.tsx",
    ],
    never: /"Create incident"|: "Create"\}/,
  },
  {
    verb: "Schedule maintenance",
    files: [
      "core/maintenance-frontend/src/pages/MaintenancesPage.tsx",
      "core/maintenance-frontend/src/components/MaintenanceEditor.tsx",
      "core/maintenance-backend/src/index.ts",
    ],
    never: /"Create maintenance"|Create maintenance\n|: "Create"\}/,
  },
  {
    verb: "Add system",
    files: [
      "core/catalog-frontend/src/components/systems/SystemsPage.tsx",
      "core/catalog-frontend/src/components/SystemEditor.tsx",
    ],
    never: /"Create system"/,
  },
  {
    verb: "New health check",
    files: ["core/healthcheck-frontend/src/pages/HealthChecksPage.tsx"],
    never: /Create check|Create your first check/,
  },
  {
    verb: "New SLO",
    files: [
      "core/slo-frontend/src/pages/SlosPage.tsx",
      "core/slo-frontend/src/components/SloEditor.tsx",
      "core/slo-backend/src/index.ts",
    ],
    // The dialog's submit may say "Create SLO": "New" opens, "Create" saves.
    never: /Create SLO objective|title: "Create SLO"|^\s*Create SLO\s*$/m,
  },
];

describe("one create verb per flow", () => {
  for (const { verb, files, never } of FLOWS) {
    it(`uses "${verb}" from the button to the dialog`, () => {
      for (const file of files) {
        const source = read(file);
        expect(`${file}: ${source.includes(verb)}`).toBe(`${file}: true`);
        expect(`${file}: ${never.test(source)}`).toBe(`${file}: false`);
      }
    });
  }
});

describe("Create is a submit word only (UX re-check L3)", () => {
  const sources = frontendSources();

  it("scans the frontends", () => {
    expect(sources.length).toBeGreaterThan(300);
  });

  it("never labels a button that opens a create flow", () => {
    const offenders = sources.flatMap(({ file, source }) =>
      [...plusButtonLabels(source), ...headerActionLabels(source)]
        .filter(({ label }) => CREATE_TEXT.test(label))
        .map(({ index, label }) => `${file}:${lineOf(source, index)} ${label.trim().replaceAll(/\s+/g, " ")}`),
    );
    expect(offenders).toEqual([]);
  });

  it("never titles the dialog or page a create flow opens", () => {
    const offenders = sources.flatMap(({ file, source }) =>
      titles(source)
        .filter(({ text }) => CREATE_TEXT.test(text))
        .map(({ index, text }) => `${file}:${lineOf(source, index)} ${text.trim().replaceAll(/\s+/g, " ")}`),
    );
    expect(offenders).toEqual([]);
  });

  it("catches the old labels", () => {
    expect(
      plusButtonLabels('<Button><Plus className="h-4" /> Create check</Button>').some(({ label }) =>
        CREATE_TEXT.test(label),
      ),
    ).toBe(true);
    expect(
      plusButtonLabels('<Button><Plus />{empty ? "Create your first announcement" : "New announcement"}</Button>').some(
        ({ label }) => CREATE_TEXT.test(label),
      ),
    ).toBe(true);
    expect(titles("<DialogTitle>Create user</DialogTitle>").some(({ text }) => CREATE_TEXT.test(text))).toBe(true);
    expect(titles('const t = { title: "Create satellite" };').some(({ text }) => CREATE_TEXT.test(text))).toBe(true);
    expect(
      headerActionLabels("actions={<Button onClick={() => setCreating(true)}>Create token</Button>}").some(
        ({ label }) => CREATE_TEXT.test(label),
      ),
    ).toBe(true);
    expect(
      titles('const title =\n    mode === "edit" ? "Edit role" : "Create role";').some(({ text }) =>
        CREATE_TEXT.test(text),
      ),
    ).toBe(true);
    // A submit may say Create.
    expect(plusButtonLabels('<Button type="submit">{pending ? "Creating..." : "Create user"}</Button>')).toEqual([]);
  });
});
