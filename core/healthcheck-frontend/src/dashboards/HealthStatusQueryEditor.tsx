import type { TypedQueryEditorProps } from "@checkstack/dashboards-common";
import { Label, Toggle } from "@checkstack/ui";
import type { HealthStatusQuery } from "@checkstack/healthcheck-common";

/** Query editor of the `healthcheck.status` data source. */
export function HealthStatusQueryEditor({
  query,
  onChange,
}: TypedQueryEditorProps<HealthStatusQuery>) {
  return (
    <div className="flex items-center gap-2">
      <Toggle
        checked={query.includeSystemRow}
        onCheckedChange={(checked) =>
          onChange({ ...query, includeSystemRow: checked })
        }
        aria-label="Include system row"
      />
      <Label>Include the overall system status as the first row</Label>
    </div>
  );
}
