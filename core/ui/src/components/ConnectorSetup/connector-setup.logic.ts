import { requiredMessage } from "@checkstack/common";
import type { EditorIssue, EditorSectionDef } from "../EditorPage";

/** Ids of the standard sections every connector setup page shares. */
export const CONNECTOR_SECTION_IDS = {
  type: "type",
  test: "test",
  status: "status",
} as const;

/** DOM id of the type picker, so the "Choose a type" issue can jump to it. */
export function connectorTypeAnchor({ prefix }: { prefix: string }): string {
  return `${prefix}-type`;
}

/**
 * The page's sections in the standard order: "Type" (create only), the
 * schema's sections, the page's own extra sections, "Test", "Status". Ids
 * must be unique: a schema section may not be called `type`, `test` or
 * `status` (the first occurrence wins, so a clash never renders twice).
 */
export function connectorSectionDefs({
  mode,
  typeTitle = "Type",
  leadSections = [],
  schemaSections,
  extraSections = [],
  hasTest,
  hasStatus,
}: {
  mode: "create" | "edit";
  /** The first section's title when "Type" says too little ("Where to keep secrets"). */
  typeTitle?: string;
  /** Custom sections that lead the page (e.g. "Before you start"), after Type. */
  leadSections?: ReadonlyArray<EditorSectionDef>;
  schemaSections: ReadonlyArray<EditorSectionDef>;
  extraSections?: ReadonlyArray<EditorSectionDef>;
  hasTest: boolean;
  hasStatus: boolean;
}): EditorSectionDef[] {
  const defs: EditorSectionDef[] = [
    ...(mode === "create" ? [{ id: CONNECTOR_SECTION_IDS.type, title: typeTitle }] : []),
    ...leadSections,
    ...schemaSections,
    ...extraSections,
    ...(hasTest ? [{ id: CONNECTOR_SECTION_IDS.test, title: "Test" }] : []),
    ...(hasStatus ? [{ id: CONNECTOR_SECTION_IDS.status, title: "Status" }] : []),
  ];
  const seen = new Set<string>();
  return defs.filter((def) => {
    if (seen.has(def.id)) return false;
    seen.add(def.id);
    return true;
  });
}

/**
 * All blockers in page order: no type chosen (create only), then the
 * schema's field issues, then the page's own.
 */
export function connectorSetupIssues({
  mode,
  typeChosen,
  prefix,
  schemaIssues,
  extraIssues = [],
}: {
  mode: "create" | "edit";
  typeChosen: boolean;
  prefix: string;
  schemaIssues: ReadonlyArray<EditorIssue>;
  extraIssues?: ReadonlyArray<EditorIssue>;
}): EditorIssue[] {
  const typeIssue: EditorIssue[] =
    mode === "create" && !typeChosen
      ? [
          {
            section: CONNECTOR_SECTION_IDS.type,
            anchor: connectorTypeAnchor({ prefix }),
            message: requiredMessage({ field: "type", verb: "choose" }),
          },
        ]
      : [];
  return [...typeIssue, ...schemaIssues, ...extraIssues];
}

/** The save bar's collapsed status text for the Status section. */
export function statusSummary({ enabled }: { enabled: boolean }): string {
  return enabled ? "On" : "Off";
}
