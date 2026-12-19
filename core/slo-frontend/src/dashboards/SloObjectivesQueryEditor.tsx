import { readyData, usePluginClient } from "@checkstack/frontend-api";
import type { TypedQueryEditorProps } from "@checkstack/dashboards-common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  FormGrid,
  FormRow,
} from "@checkstack/ui";
import { SloApi } from "../api";
import {
  SLO_MODE_LABELS,
  SloQueryModeSchema,
  objectiveLabel,
  type SloObjectivesQuery,
} from "@checkstack/slo-common";

// Radix Select disallows "" as an item value.
const ALL_OBJECTIVES = "__all__";

/** Query editor of the `slo.objectives` data source. */
export function SloObjectivesQueryEditor({
  systemId,
  query,
  onChange,
}: TypedQueryEditorProps<SloObjectivesQuery>) {
  const client = usePluginClient(SloApi);
  // Picker options: without ready data the picker offers "All objectives".
  const items =
    readyData(
      client.getObjectivesForSystem.useGatedQuery(
        { systemId },
        { enabled: systemId !== "" },
      ),
    ) ?? [];

  return (
    <FormGrid>
      <FormRow label="Show">
        <Select
          value={query.mode}
          onValueChange={(value) => {
            const parsed = SloQueryModeSchema.safeParse(value);
            if (parsed.success) onChange({ ...query, mode: parsed.data });
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SloQueryModeSchema.options.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {SLO_MODE_LABELS[mode]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormRow>
      <FormRow label="Objective">
        <Select
          value={query.objectiveId === "" ? ALL_OBJECTIVES : query.objectiveId}
          onValueChange={(value) =>
            onChange({
              ...query,
              objectiveId: value === ALL_OBJECTIVES ? "" : value,
            })
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Select an objective" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_OBJECTIVES}>All objectives</SelectItem>
            {items.map((item) => (
              <SelectItem key={item.objective.id} value={item.objective.id}>
                {objectiveLabel(item.objective)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormRow>
    </FormGrid>
  );
}
