import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: every Home section renders through the shared frame
 * (`SectionCard` from `@checkstack/ui`), so the page reads as one design:
 * one header size, one row, one action style. A section that hand-builds its
 * own heading or its own bordered card is the exact drift this prevents.
 *
 * Two checks:
 *  1. COMPLETENESS - every `HomeSectionSlot` registration in the repo is in
 *     {@link HOME_SECTION_FILES}. Adding a section without listing the files
 *     that render it fails here, so it cannot skip the check.
 *  2. FRAME - every listed file uses `SectionCard` (or its collapsed form), has
 *     no raw `<h1>`..`<h6>` (the frame owns every heading), and does not
 *     hand-roll a bordered `bg-card` box.
 *
 * Static on purpose: a DOM test would need every section's data mocked and
 * would only cover the states it mounts; the source guard covers every state
 * (loading, error, empty, loaded) of every file at once.
 */

const ROOT = join(import.meta.dir, "..");

/** Home section registration id -> the files that render its frames. */
const HOME_SECTION_FILES: Readonly<Record<string, readonly string[]>> = {
  // Triage's section: verdict, Needs attention, For you, Platform problems.
  "home-section": [
    "core/triage-frontend/src/pages/HomeTriagePage.tsx",
    "core/triage-frontend/src/components/HomeTriageSkeleton.tsx",
    "core/triage-frontend/src/components/HomeVerdictBar.tsx",
    "core/triage-frontend/src/components/TriageQueue.tsx",
    "core/triage-frontend/src/components/MyTasksPanel.tsx",
    "core/triage-frontend/src/components/PlatformProblems.tsx",
  ],
  "home-coverage-gaps": ["core/triage-frontend/src/components/CoverageGapsSection.tsx"],
  "home-open-problems": ["core/triage-frontend/src/components/HomeOpenProblems.tsx"],
  "home-changed": ["core/problems-frontend/src/home/HomeChangedSection.tsx"],
  "home-reliability": ["core/slo-frontend/src/home/HomeReliabilitySection.tsx"],
  "home.get-started": ["core/tips-frontend/src/home/HomeGetStartedView.tsx"],
  "home.tour-welcome": ["core/tips-frontend/src/tour/TourWelcomeCardView.tsx"],
  "home.cards": ["core/announcement-frontend/src/components/DashboardAnnouncements.tsx"],
  "pinned-dashboards": ["core/dashboards-frontend/src/components/PinnedDashboardsSection.tsx"],
};

/**
 * Dashboard widgets that sit on Home inside a pinned dashboard (the default
 * Home dashboard places them). They are the same sections to the reader, so
 * they follow the same rule.
 */
const HOME_WIDGET_FILES: readonly string[] = [
  "core/dashboard-frontend/src/components/DashboardSystemHealthSection.tsx",
  "core/dashboard-frontend/src/components/DashboardRecentActivitySection.tsx",
];

const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

/** Ids of every `ext.slot(HomeSectionSlot, { id: "..." })` in a frontend package. */
function registeredHomeSections(): string[] {
  const ids: string[] = [];
  for (const pattern of ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx"]) {
    for (const path of new Glob(pattern).scanSync(ROOT)) {
      if (/\.(?:test|stories)\.tsx$/.test(path)) continue;
      const source = read(path);
      for (const match of source.matchAll(
        /ext\.slot\(\s*HomeSectionSlot\s*,\s*\{\s*id:\s*"([^"]+)"/g,
      )) {
        ids.push(match[1]!);
      }
    }
  }
  return ids.toSorted();
}

/** The problems found in one source file (empty when it follows the rule). */
export function frameProblems({ source }: { source: string }): string[] {
  const problems: string[] = [];
  if (!/\bSectionCard\b|\bVerdictFrame\b|\bCollapsedSectionRow\b/.test(source)) {
    problems.push("does not render through SectionCard");
  }
  if (/<h[1-6][\s>]/.test(source)) {
    problems.push("renders a raw heading (the frame owns every heading)");
  }
  if (/border-border[^"`]*bg-card|bg-card[^"`]*border-border/.test(source)) {
    problems.push("hand-builds a bordered bg-card box (use SectionCard)");
  }
  return problems;
}

describe("Home sections render through the shared frame", () => {
  test("every registered Home section is covered by this guard", () => {
    expect(registeredHomeSections()).toEqual(Object.keys(HOME_SECTION_FILES).toSorted());
  });

  test("every section and widget file uses the frame and no bare headings", () => {
    const files = [...Object.values(HOME_SECTION_FILES).flat(), ...HOME_WIDGET_FILES];
    expect(files.length).toBeGreaterThan(10);
    const violations = files.flatMap((file) =>
      frameProblems({ source: read(file) }).map((problem) => `${file}: ${problem}`),
    );
    expect(violations).toEqual([]);
  });

  test("the checker flags a bare heading and a hand-built card", () => {
    expect(frameProblems({ source: `<h2 className="font-semibold">Mine</h2>` })).toEqual([
      "does not render through SectionCard",
      "renders a raw heading (the frame owns every heading)",
    ]);
    expect(
      frameProblems({
        source: `import { SectionCard } from "@checkstack/ui"; <div className="rounded-lg border border-border bg-card" />`,
      }),
    ).toEqual(["hand-builds a bordered bg-card box (use SectionCard)"]);
    expect(frameProblems({ source: `<SectionCard title="Ok">x</SectionCard>` })).toEqual([]);
  });
});
