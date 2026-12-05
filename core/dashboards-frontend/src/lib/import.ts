import { DashboardExportSchema, type DashboardExport } from "@checkstack/dashboards-common";

export type DashboardImportResult =
  | { ok: true; value: DashboardExport }
  | { ok: false; error: string };

/** Parse an exported dashboard JSON document; returns a message on failure. */
export function parseDashboardImport(text: string): DashboardImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not valid JSON." };
  }
  const parsed = DashboardExportSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` at ${issue.path.join(".")}` : "";
    return { ok: false, error: `Not a dashboard export${where}: ${issue?.message ?? "invalid"}` };
  }
  return { ok: true, value: parsed.data };
}
