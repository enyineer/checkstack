/**
 * Guard (UX critic M16 / L3): the button that starts a create, the dialog it
 * opens and the dialog's submit use ONE verb. "Report incident" opening a
 * "Create incident" dialog with a "Create" button read as three actions.
 *
 * The verbs: "New <thing>" for documents you build (automation, dashboard,
 * status page, SLO; their submit says "Create"), "Add" for inventory (system,
 * group), and the domain verbs "Report incident" and "Schedule maintenance".
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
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
