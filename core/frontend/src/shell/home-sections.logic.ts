import {
  evaluateGate,
  type Gate,
  type GatePrincipal,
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
}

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
    entries.push({
      id: section.id,
      order: section.order ?? 0,
      extensionId: section.extensionId,
      gate: section.gate,
      pageTitle: section.pageTitle === true,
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
