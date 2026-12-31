/**
 * Welcome-tour audit (pure). `bun run check:tour` runs it over every frontend
 * plugin and fails CI on any gap, so the tour cannot silently fall behind the
 * app: a listed IA route with no chapter, a step that points at a page or
 * anchor that does not exist, or an anchor nothing uses.
 *
 * See `docs/src/content/docs/developer-guide/frontend/tour-chapters.md`.
 */
import { IA_LEVEL1, IaNodes } from "../core/common/src/ia.ts";
import { resolveText } from "../core/common/src/index.ts";
import {
  chapterRoutes,
  resolveContributedChapters,
  type TourChapterDef,
  type TourContribution,
} from "../core/tips-common/src/tour.ts";
import type { FrontendPlugin } from "../core/frontend-api/src/plugin.ts";
import { revealTarget } from "../core/frontend-api/src/shell-navigation.ts";
import { resolveAppRoute } from "../core/frontend-api/src/plugin-registry.ts";
import { resolvePluginRoutes } from "../core/frontend-api/src/resolve-plugin-routes.ts";

export type TourGapKind =
  | "route-without-chapter"
  | "unknown-anchor"
  | "unused-anchor"
  | "stale-exemption"
  | "duplicate-chapter"
  | "orphan-step"
  | "unrevealable-anchor"
  | "wrong-anchor"
  | "empty-contributed-chapter";

export interface TourGap {
  kind: TourGapKind;
  message: string;
}

/**
 * The Settings sections. A page there is found through the Settings
 * navigation (the user menu's Settings entry and its own section list), so the
 * tour does not have to walk to every settings page; a chapter MAY still cover
 * one. Every other listed route (the workspace: Systems, Monitors, Incidents,
 * Explore, Automations) must be in a chapter or declare its own exemption with
 * `defineTourContribution({ exempt })` next to its route.
 */
const SETTINGS_NODES: ReadonlySet<string> = new Set([
  IaNodes.settings,
  IaNodes.settingsPersonal,
  IaNodes.settingsOrganization,
  IaNodes.settingsPlatform,
]);

/** The slot id of tour contributions (kept as data so this guard never imports React). */
const TOUR_SLOT_ID = "tips.tour.chapters";

const NAV_PREFIX = "nav:";

interface ListedRoute {
  id: string;
  path: string;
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
        listed.push({ id: app.id, path: app.path, parentNode: ia.parent });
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
    const route = listed.find((entry) => entry.id === value);
    if (!route) return `"${value}" is not a listed route`;
    const parent = IA_LEVEL1.find((node) => node.id === route.parentNode);
    if (!parent) {
      return `"${value}" is not a sidebar child (its parent "${route.parentNode}" is not a level-1 node)`;
    }
    // The page a level-1 entry opens has no entry of its own under it.
    return route.path.replace(/\/$/, "") === parent.landing
      ? `"${value}" is the page of the "${parent.id}" entry itself (use navAnchor(IaNodes.${parent.id}))`
      : undefined;
  }
  if (kind === "settings") {
    return settingsPageIds.has(value)
      ? undefined
      : `no settings page "${value}"`;
  }
  return `unknown nav anchor kind "${kind}"`;
}

/**
 * Whether the shell can bring a navigation anchor into view for "Show me
 * where" on a phone or tablet (open the drawer, unfold the group). The main
 * sidebar's entries (`nav:node:*`, `nav:route:*`) can be; a Settings page entry
 * (`nav:settings:*`) lives in the Settings sidebar mode, which the reveal
 * cannot open from another page, so a step anchored there would show nothing
 * off the Settings pages. Pure.
 */
export function anchorRevealProblem({
  anchor,
}: {
  anchor: string;
}): string | undefined {
  const target = revealTarget({ anchor });
  if (!target) return "the shell has no way to reveal it";
  if (target.kind === "settings") {
    return "it is in the Settings navigation, which the shell cannot reveal from another page (anchor the Settings entry, navAnchor(IaNodes.settings), or an element on the page instead)";
  }
  return undefined;
}

export function auditTour({
  plugins,
  sourceAnchors,
}: {
  plugins: readonly FrontendPlugin[];
  /** Static `data-tour` / `tourAnchor` ids found in source (not `nav:*`). */
  sourceAnchors: readonly string[];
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

  // Coverage: every listed workspace route is in a chapter or exempted by
  // its owner. Settings pages are reached through the Settings navigation.
  const covered = new Set<string>();
  for (const chapter of chapters) {
    for (const route of chapterRoutes({ chapter })) covered.add(route.id);
  }
  const exempted = new Set<string>();
  for (const contribution of contributions) {
    for (const exemption of contribution.exempt) exempted.add(exemption.route.id);
  }
  const tourRequired = listed.filter((route) => !SETTINGS_NODES.has(route.parentNode));
  for (const route of tourRequired) {
    if (covered.has(route.id) || exempted.has(route.id)) continue;
    gaps.push({
      kind: "route-without-chapter",
      message: `listed route "${route.id}" is in no tour chapter (add it to a chapter's \`covers\` or a step \`route\`, or exempt it with a reason in its plugin's defineTourContribution({ exempt }))`,
    });
  }

  // An exemption must still be needed.
  for (const routeId of exempted) {
    if (!allIds.has(routeId)) {
      gaps.push({
        kind: "stale-exemption",
        message: `exemption "${routeId}" names a route no plugin registers`,
      });
    } else if (!tourRequired.some((route) => route.id === routeId)) {
      gaps.push({
        kind: "stale-exemption",
        message: `exemption "${routeId}" is not a listed workspace route, so it needs none`,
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
        if (
          step.anchor.startsWith(NAV_PREFIX) &&
          /\btop bar\b/i.test(resolveText(step.text))
        ) {
          gaps.push({
            kind: "wrong-anchor",
            message: `${chapter.id}/${step.id}: the text names the top bar, but anchor "${step.anchor}" is in the sidebar (put tourAnchor(...) on the element in the top bar)`,
          });
        }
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
          } else {
            const revealProblem = anchorRevealProblem({ anchor: step.anchor });
            if (revealProblem) {
              gaps.push({
                kind: "unrevealable-anchor",
                message: `${chapter.id}/${step.id}: anchor "${step.anchor}" cannot be shown on a narrow screen: ${revealProblem}`,
              });
            }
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
