import { isAccessRuleSatisfied, type AccessRule } from "@checkstack/common";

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
  /** The rule needed to see the section; none means everyone may. */
  accessRule?: AccessRule;
}

const compareIds = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

/**
 * The sections Home renders, top to bottom: those the visitor may see
 * (no `accessRule`, or one of `grantedRules` satisfies it), ordered by
 * ascending `order`, then id. A duplicate id keeps the first registered.
 */
export function homeSections({
  sections,
  grantedRules,
}: {
  sections: ReadonlyArray<{
    extensionId: string;
    id: string;
    order?: number;
    accessRule?: AccessRule;
  }>;
  grantedRules: readonly string[];
}): HomeSectionEntry[] {
  const seen = new Set<string>();
  const entries: HomeSectionEntry[] = [];
  for (const section of sections) {
    if (section.id.length === 0 || seen.has(section.id)) continue;
    seen.add(section.id);
    if (
      section.accessRule !== undefined &&
      !isAccessRuleSatisfied([...grantedRules], section.accessRule)
    ) {
      continue;
    }
    entries.push({
      id: section.id,
      order: section.order ?? 0,
      extensionId: section.extensionId,
      accessRule: section.accessRule,
    });
  }
  return entries.toSorted((a, b) =>
    a.order === b.order ? compareIds(a.id, b.id) : a.order - b.order,
  );
}
