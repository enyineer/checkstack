import { requiredMessage } from "@checkstack/common";
export interface CreateDashboardErrors {
  system?: string;
  title?: string;
  import?: string;
}

/**
 * The inline errors of the "New dashboard" dialog. An imported dashboard
 * supplies its own title, so `effectiveTitle` is the typed title or, failing
 * that, the import's.
 */
export function deriveCreateDashboardErrors({
  systemId,
  effectiveTitle,
  importing,
  importText,
  importOk,
}: {
  systemId: string;
  effectiveTitle: string;
  /** "Import JSON" is the chosen start. */
  importing: boolean;
  importText: string;
  /** The pasted JSON parsed as a dashboard export. */
  importOk: boolean;
}): CreateDashboardErrors {
  let importError: string | undefined;
  if (importing && !importOk) {
    importError =
      importText.trim() === ""
        ? "Paste a dashboard exported as JSON."
        : "Fix the pasted JSON first.";
  }
  return {
    system: systemId === "" ? "Choose a system, or a global dashboard." : undefined,
    title: effectiveTitle === "" ? requiredMessage({ field: "title" }) : undefined,
    import: importError,
  };
}

export function hasCreateDashboardErrors(errors: CreateDashboardErrors): boolean {
  return (
    errors.system !== undefined ||
    errors.title !== undefined ||
    errors.import !== undefined
  );
}
