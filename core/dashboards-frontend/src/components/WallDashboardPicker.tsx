import React, { useMemo } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi } from "@checkstack/dashboards-common";
import type { WallLinkTargetPickerProps } from "@checkstack/triage-common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";

/**
 * Dashboard picker of the create-wall-link dialog. Lists the dashboards the
 * caller can open (`listDashboards` is already narrowed to what they can see);
 * the server re-checks the choice when the link is created.
 */
export const WallDashboardPicker: React.FC<WallLinkTargetPickerProps> = ({
  value,
  onChange,
  labelledBy,
}) => {
  const client = usePluginClient(DashboardsApi);
  const { data, isLoading } = client.listDashboards.useQuery({});
  const dashboards = useMemo(
    () =>
      (data?.dashboards ?? []).toSorted((a, b) => a.title.localeCompare(b.title)),
    [data],
  );
  return (
    <Select
      value={value ?? ""}
      onValueChange={(id) =>
        onChange({
          id,
          name: dashboards.find((dashboard) => dashboard.id === id)?.title,
        })
      }
      disabled={isLoading}
    >
      <SelectTrigger aria-labelledby={labelledBy}>
        <SelectValue
          placeholder={isLoading ? "Loading dashboards..." : "Pick a dashboard"}
        />
      </SelectTrigger>
      <SelectContent>
        {dashboards.map((dashboard) => (
          <SelectItem key={dashboard.id} value={dashboard.id}>
            {dashboard.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
