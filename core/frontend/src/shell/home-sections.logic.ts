import type { ComponentType } from "react";
import {
  evaluateGate,
  type Gate,
  type GatePrincipal,
  type Text,
  resolveText,
} from "@checkstack/common";

/**
 * Pure section selection for Home (`/`). Sections come from
 * `HomeSectionSlot`; the shell renders every section the visitor may see,
 * stacked. No React, so it is unit-tested directly.
 */
export interface HomeSectionEntry {
  /** Stable id. */
  id: string;
  order: number;
  /** The slot extension id that renders it. */
  extensionId: string;
  /** The gate a visitor must pass to see the section; none means everyone may. */
  gate?: Gate;
  /** The section renders Home's page title and the top cards under it. */
  pageTitle: boolean;
  /** Which band the section lives in. */
  band: HomeBand;
  /** Short label of the collapsed row and the Customize menu. */
  title: string;
  /** May the user hide it (lower band only; the top band never can). */
  hideable: boolean;
  /** The section's own loading frame (see `HomeSectionMetadata.fallback`). */
  fallback?: ComponentType;
}

export type HomeBand = "top" | "lower";

const compareIds = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

/**
 * The sections Home renders, top to bottom: those the visitor may see (no
 * `gate`, or `principal` passes it through `evaluateGate`), ordered by
 * ascending `order`, then id. A duplicate id keeps the first registered.
 */
export function homeSections({
  sections,
  principal,
}: {
  sections: ReadonlyArray<{
    extensionId: string;
    id: string;
    order?: number;
    gate?: Gate;
    pageTitle?: boolean;
    band?: HomeBand;
    title?: Text;
    hideable?: boolean;
    fallback?: ComponentType;
  }>;
  principal: GatePrincipal;
}): HomeSectionEntry[] {
  const seen = new Set<string>();
  const entries: HomeSectionEntry[] = [];
  for (const section of sections) {
    if (section.id.length === 0 || seen.has(section.id)) continue;
    seen.add(section.id);
    if (
      section.gate !== undefined &&
      !evaluateGate({ gate: section.gate, principal })
    ) {
      continue;
    }
    // A top-band section is never hideable, whatever it declares; a title
    // section always lives in the top band (it renders Home's h1).
    const band: HomeBand =
      section.band === "lower" && section.pageTitle !== true ? "lower" : "top";
    entries.push({
      id: section.id,
      order: section.order ?? 0,
      extensionId: section.extensionId,
      gate: section.gate,
      pageTitle: section.pageTitle === true,
      band,
      title: resolveText(section.title ?? section.id),
      hideable: band === "lower" && section.hideable !== false,
      fallback: section.fallback,
    });
  }
  return entries.toSorted((a, b) =>
    a.order === b.order ? compareIds(a.id, b.id) : a.order - b.order,
  );
}

/**
 * Who renders Home's page title (the one h1) and the `HomeTopSlot` cards
 * under it: a visible section that declares `pageTitle` (the triage queue,
 * or the open problems for a caller the queue is hidden from), else the shell
 * itself. Either way the title is the first thing on the page and is rendered
 * once.
 */
export function homeHeaderOwner({
  sections,
}: {
  sections: ReadonlyArray<Pick<HomeSectionEntry, "pageTitle">>;
}): "section" | "shell" {
  return sections.some((section) => section.pageTitle) ? "section" : "shell";
}

/** Home's two bands, each stacked by `order`, then id. */
export interface HomeBands {
  top: HomeSectionEntry[];
  /** Lower-band sections the user has not hidden. */
  lower: HomeSectionEntry[];
  /** Every hideable lower-band section (hidden or not): the Customize menu. */
  customizable: HomeSectionEntry[];
}

/**
 * Split the visible sections into the top band and the lower band. A lower
 * section the user hid (`hiddenSections`, only hideable ones count) is left
 * out of `lower` but stays in `customizable` so it can be turned back on.
 * Ids in `hiddenSections` that name a top-band section (or nothing) are
 * ignored: the top band can never be hidden.
 */
export function homeBands({
  sections,
  hiddenSections,
}: {
  /** Output of {@link homeSections} (already sorted). */
  sections: readonly HomeSectionEntry[];
  hiddenSections: readonly string[];
}): HomeBands {
  const hidden = new Set(hiddenSections);
  const top = sections.filter((section) => section.band === "top");
  const lowerAll = sections.filter((section) => section.band === "lower");
  return {
    top,
    lower: lowerAll.filter(
      (section) => !(section.hideable && hidden.has(section.id)),
    ),
    customizable: lowerAll.filter((section) => section.hideable),
  };
}

/**
 * Whether a lower-band section is folded to its header. The USER's choice
 * (`choices[id]`: `true` folded, `false` unfolded) always wins, in both
 * directions and across refetches; a section the user never touched follows
 * the default: folded while Home is red. Nothing folds by default before the
 * attention state is known (`loaded`), so a slow first answer never flashes
 * folded sections.
 */
export function isSectionCollapsed({
  band,
  attention,
  choices,
  id,
}: {
  band: HomeBand;
  attention: { red: boolean; loaded: boolean };
  choices: Readonly<Record<string, boolean>>;
  id: string;
}): boolean {
  if (band === "top") return false;
  const choice = choices[id];
  if (choice !== undefined) return choice;
  return attention.loaded && attention.red;
}

/**
 * The hidden-section ids after toggling one in the Customize menu. Only a
 * hideable lower-band section can be toggled; every other stored id is kept
 * (it may belong to a section this caller does not see right now).
 */
export function toggleHiddenSection({
  hiddenSections,
  id,
  customizable,
}: {
  hiddenSections: readonly string[];
  id: string;
  customizable: ReadonlyArray<Pick<HomeSectionEntry, "id">>;
}): string[] {
  if (!customizable.some((section) => section.id === id)) {
    return [...hiddenSections];
  }
  return hiddenSections.includes(id)
    ? hiddenSections.filter((hidden) => hidden !== id)
    : [...hiddenSections, id];
}

/**
 * The section that shows Home's loading frame in its place while its chunk
 * downloads: the first (lowest `order`) visible section that declares
 * `pageTitle`, i.e. the one that renders Home's header. Only it gets a frame:
 * a second title section (open problems, which renders nothing for a caller
 * who gets the queue) would otherwise stack a second header skeleton.
 */
export function homeHeaderSection<
  T extends Pick<HomeSectionEntry, "pageTitle">,
>({ sections }: { sections: readonly T[] }): T | undefined {
  return sections.find((section) => section.pageTitle);
}
