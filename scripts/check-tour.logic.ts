/**
 * Welcome-tour audit (pure). `bun run check:tour` runs it over every frontend
 * plugin and fails CI on any gap, so the tour cannot silently fall behind the
 * app: a listed IA route with no chapter, a step that points at a page or
 * anchor that does not exist, or an anchor nothing uses.
 *
 * See `docs/src/content/docs/developer-guide/frontend/tour-chapters.md`.
 */
import { IA_LEVEL1, IaNodes } from "../core/common/src/ia.ts";
import {
  chapterRoutes,
  resolveContributedChapters,
  type TourChapterDef,
  type TourContribution,
} from "../core/tips-common/src/tour.ts";
import type { FrontendPlugin } from "../core/frontend-api/src/plugin.ts";
import { resolveAppRoute } from "../core/frontend-api/src/plugin-registry.ts";
import { resolvePluginRoutes } from "../core/frontend-api/src/resolve-plugin-routes.ts";

export type TourGapKind =
  | "route-without-chapter"
  | "unknown-anchor"
  | "unused-anchor"
  | "stale-exemption"
  | "weak-exemption"
  | "duplicate-chapter"
  | "orphan-step"
  | "empty-contributed-chapter";

export interface TourGap {
  kind: TourGapKind;
  message: string;
}

/**
 * Listed routes that deliberately have no chapter of their own, by route id,
 * with the reason. Keep the reasons honest: a page belongs here only when a
 * chapter would add nothing a person cannot see from the page itself, or when
 * the Settings overview chapter already explains where it lives.
 */
export const TOUR_EXEMPTIONS: Readonly<Record<string, string>> = {
  "ai.memories":
    "Part of the assistant, which opens from the top bar and explains itself; the page is a plain list of saved memories.",
  "ai.skills":
    "Part of the assistant, which opens from the top bar and explains itself; the page is a plain list of saved skills.",
  "announcement.manage":
    "A single-purpose page with its own tip explaining announcements; the Settings overview shows where it lives.",
  "api-docs.docs":
    "Developer reference for integrators (API explorer and SDK); not part of day-to-day use, and the page documents itself.",
  "automation.settings":
    "An admin page with one setting (how long finished runs are kept) that the page explains itself; the Settings overview shows where it lives.",
  "problems.problems":
    "An admin page with one setting (how long closed problems are kept) that the page explains itself; the Settings overview shows where it lives.",
  "integration.list":
    "A provider list with in-page setup; the Settings overview shows where it lives and the integrations guide covers each provider.",
  "navigation.findability":
    "A platform-admin tuning page for search and the command palette; the page explains each option.",
  "pluginmanager.installed":
    "A platform-admin page with its own tip about installing plugins; the Settings overview shows where it lives.",
  "problems.problems":
    "A platform-admin page with one setting (how long closed problems are kept) that the page explains itself; the Settings overview shows where it lives.",
  "queue.settings":
    "A platform-admin infrastructure page; the Settings overview shows where it lives and the page documents each option.",
  "satellite.list":
    "A platform-admin page with its own tip about satellites; the Settings overview shows where it lives.",
  "script-packages.settings":
    "A platform-admin page for sandbox packages with a dedicated guide; the Settings overview shows where it lives.",
  "secrets.home":
    "A single-purpose list of named secrets; the Settings overview shows where it lives.",
  "theme.appearance":
    "A personal appearance form (theme, density, tips) that is self-explanatory; the Settings overview shows where it lives.",
  "usage-reporting.settings":
    "A platform-admin opt-in page that explains each reporting level on the page itself.",
};

/** The slot id of tour contributions (kept as data so this guard never imports React). */
const TOUR_SLOT_ID = "tips.tour.chapters";

const NAV_PREFIX = "nav:";

interface ListedRoute {
  id: string;
  parentNode: string;
}

/** The contributions every plugin made to the tour slot. */
export function collectContributions({
  plugins,
}: {
  plugins: readonly FrontendPlugin[];
}): TourContribution[] {
  const out: TourContribution[] = [];
  for (const plugin of plugins) {
    for (const extension of plugin.extensions ?? []) {
      if (extension.slot.id !== TOUR_SLOT_ID) continue;
      const metadata = extension.metadata as
        | { contribution?: TourContribution }
        | undefined;
      if (metadata?.contribution) out.push(metadata.contribution);
    }
  }
  return out;
}

function listedRoutes({
  plugins,
}: {
  plugins: readonly FrontendPlugin[];
}): { listed: ListedRoute[]; allIds: Set<string> } {
  const listed: ListedRoute[] = [];
  const allIds = new Set<string>();
  for (const plugin of plugins) {
    // Hand-written routes plus the ones a settings page synthesizes.
    for (const route of resolvePluginRoutes({ plugin, plugins })) {
      const app = resolveAppRoute(route);
      allIds.add(app.id);
      const ia = app.ia;
      if (ia && "parent" in ia && ia.listed !== false) {
        listed.push({ id: app.id, parentNode: ia.parent });
      }
    }
  }
  return { listed, allIds };
}

/** Everything a step may anchor to, by prefix. */
function navAnchorProblem({
  anchor,
  listed,
  settingsPageIds,
}: {
  anchor: string;
  listed: readonly ListedRoute[];
  settingsPageIds: ReadonlySet<string>;
}): string | undefined {
  const rest = anchor.slice(NAV_PREFIX.length);
  const [kind, ...tail] = rest.split(":");
  const value = tail.join(":");
  if (kind === "node") {
    const nodes = new Set<string>([
      ...IA_LEVEL1.map((node) => node.id),
      IaNodes.settings,
    ]);
    return nodes.has(value as never) ? undefined : `no IA node "${value}"`;
  }
  if (kind === "route") {
    const level1 = new Set<string>(IA_LEVEL1.map((node) => node.id));
    const route = listed.find((entry) => entry.id === value);
    if (!route) return `"${value}" is not a listed route`;
    return level1.has(route.parentNode)
      ? undefined
      : `"${value}" is not a sidebar child (its parent "${route.parentNode}" is not a level-1 node)`;
  }
  if (kind === "settings") {
    return settingsPageIds.has(value)
      ? undefined
      : `no settings page "${value}"`;
  }
  return `unknown nav anchor kind "${kind}"`;
}

export function auditTour({
  plugins,
  sourceAnchors,
  exemptions = TOUR_EXEMPTIONS,
}: {
  plugins: readonly FrontendPlugin[];
  /** Static `data-tour` / `tourAnchor` ids found in source (not `nav:*`). */
  sourceAnchors: readonly string[];
  exemptions?: Readonly<Record<string, string>>;
}): TourGap[] {
  const gaps: TourGap[] = [];
  const contributions = collectContributions({ plugins });
  const defined: TourChapterDef[] = contributions.flatMap(
    (contribution) => contribution.chapters,
  );
  const stepContributions = contributions.flatMap(
    (contribution) => contribution.steps ?? [],
  );
  // Chapters as a person sees them: platform chapters assembled from the
  // steps plugins contributed to them.
  const chapters = resolveContributedChapters({
    chapters: defined,
    steps: stepContributions,
  });
  const { listed, allIds } = listedRoutes({ plugins });
  const settingsPageIds = new Set<string>(
    plugins.flatMap((plugin) =>
      (plugin.settings?.pages ?? []).map((page) => page.descriptor.id),
    ),
  );

  const definedIds = new Set(defined.map((chapter) => chapter.id));
  for (const { chapter, step } of stepContributions) {
    if (!definedIds.has(chapter)) {
      gaps.push({
        kind: "orphan-step",
        message: `step "${step.id}" is contributed to chapter "${chapter}", which no plugin defines`,
      });
    }
  }
  const assembledIds = new Set(chapters.map((chapter) => chapter.id));
  for (const chapter of defined) {
    if (chapter.contributed && !assembledIds.has(chapter.id)) {
      gaps.push({
        kind: "empty-contributed-chapter",
        message: `chapter "${chapter.id}" takes contributed steps but no plugin contributes one`,
      });
    }
  }

  const seen = new Set<string>();
  for (const chapter of defined) {
    if (seen.has(chapter.id)) {
      gaps.push({
        kind: "duplicate-chapter",
        message: `chapter "${chapter.id}" is contributed twice`,
      });
    }
    seen.add(chapter.id);
  }

  // Coverage: every listed route is in a chapter or exempt.
  const covered = new Set<string>();
  for (const chapter of chapters) {
    for (const route of chapterRoutes({ chapter })) covered.add(route.id);
  }
  for (const contribution of contributions) {
    for (const exemption of contribution.exempt) {
      covered.add(exemption.route.id);
    }
  }
  for (const route of listed) {
    if (covered.has(route.id) || exemptions[route.id] !== undefined) continue;
    gaps.push({
      kind: "route-without-chapter",
      message: `listed route "${route.id}" is in no tour chapter (add it to a chapter's \`covers\` or a step \`route\`, or add a reasoned exemption)`,
    });
  }

  // Exemptions must be real, reasoned and still needed.
  for (const [routeId, reason] of Object.entries(exemptions)) {
    if (reason.trim().length < 10) {
      gaps.push({
        kind: "weak-exemption",
        message: `the exemption for "${routeId}" needs a real reason`,
      });
    }
    const isListed = listed.some((route) => route.id === routeId);
    if (allIds.has(routeId) && !isListed) {
      gaps.push({
        kind: "stale-exemption",
        message: `exemption "${routeId}" is not a listed route, so it needs none`,
      });
    } else if (!allIds.has(routeId)) {
      gaps.push({
        kind: "stale-exemption",
        message: `exemption "${routeId}" names a route no plugin registers`,
      });
    } else if (covered.has(routeId)) {
      gaps.push({
        kind: "stale-exemption",
        message: `exemption "${routeId}" is covered by a chapter now; remove it`,
      });
    }
  }

  // Anchors: every anchor a step uses exists, every anchor in source is used.
  const usedAnchors = new Set<string>();
  for (const chapter of chapters) {
    for (const level of chapter.levels) {
      for (const step of level.steps) {
        if (!step.anchor) continue;
        usedAnchors.add(step.anchor);
        if (step.anchor.startsWith(NAV_PREFIX)) {
          const problem = navAnchorProblem({
            anchor: step.anchor,
            listed,
            settingsPageIds,
          });
          if (problem) {
            gaps.push({
              kind: "unknown-anchor",
              message: `${chapter.id}/${step.id}: anchor "${step.anchor}": ${problem}`,
            });
          }
        } else if (!sourceAnchors.includes(step.anchor)) {
          gaps.push({
            kind: "unknown-anchor",
            message: `${chapter.id}/${step.id}: anchor "${step.anchor}" is not declared on any element (use tourAnchor("${step.anchor}"))`,
          });
        }
      }
    }
  }
  for (const anchor of sourceAnchors) {
    if (!usedAnchors.has(anchor)) {
      gaps.push({
        kind: "unused-anchor",
        message: `anchor "${anchor}" is declared in source but no chapter step uses it`,
      });
    }
  }
  return gaps;
}

/** Static anchor ids in a source file: `tourAnchor("x")` and `data-tour="x"`. */
export function extractSourceAnchors({
  source,
}: {
  source: string;
}): string[] {
  const out: string[] = [];
  for (const match of source.matchAll(
    // `\(\s*(?:\{\s*)?` is `\(\s*\{?\s*` without two adjacent `\s*`.
    /(?:tourAnchor\(\s*(?:\{\s*)?|data-tour=\{?\s*)["']([^"'`${}]+)["']/g,
  )) {
    const id = match[1];
    if (!id.startsWith(NAV_PREFIX)) out.push(id);
  }
  return out;
}
