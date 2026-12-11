import type { ResultSection } from "@checkstack/common";

/** A collector section that has a custom viewer kind. */
export interface CustomViewTarget {
  sectionId: string;
  label: string;
  viewerKind: string;
  value: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The value sections of an envelope whose collector names a viewer kind, in
 * section order. A collector's value section id is its entry id.
 */
export function customViewTargets({
  sections,
  viewerKinds,
}: {
  sections: ReadonlyArray<ResultSection>;
  viewerKinds: ReadonlyMap<string, string>;
}): CustomViewTarget[] {
  return sections.flatMap((section) => {
    if (section.kind !== "value") return [];
    const viewerKind = viewerKinds.get(section.id);
    if (!viewerKind || !isRecord(section.value)) return [];
    return [{ sectionId: section.id, label: section.label, viewerKind, value: section.value }];
  });
}
