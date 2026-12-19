import React, { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import type { WallLinkEnvironmentPickerProps } from "@checkstack/triage-common";
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";

/** Select value of "every environment" (a Select item needs a non-empty value). */
const ALL_ENVIRONMENTS = "__all__";

/**
 * Environment picker of the create-wall-link dialog (fills triage's
 * `WallLinkEnvironmentPickerSlot`; triage cannot import the catalog). The link
 * then shows each system's status in that environment only. Renders nothing
 * while the instance has no environments.
 */
export const WallLinkEnvironmentPicker: React.FC<
  WallLinkEnvironmentPickerProps
> = ({ value, onChange, labelledBy }) => {
  const client = usePluginClient(CatalogApi);
  // Environment names only (a label lookup): no ready list = no names.
  const data = readyData(client.listEnvironments.useGatedQuery({}));
  const environments = useMemo(
    () => (data ?? []).toSorted((a, b) => a.name.localeCompare(b.name)),
    [data],
  );
  if (environments.length === 0) return null;
  const labelId = labelledBy ?? "wall-link-environment-label";
  return (
    <div className="space-y-2">
      <Label id={labelId}>Environment</Label>
      <Select
        value={value ?? ALL_ENVIRONMENTS}
        onValueChange={(next) =>
          onChange(next === ALL_ENVIRONMENTS ? undefined : next)
        }
      >
        <SelectTrigger aria-labelledby={labelId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_ENVIRONMENTS}>All environments</SelectItem>
          {environments.map((environment) => (
            <SelectItem key={environment.id} value={environment.id}>
              {environment.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        The wall shows each system&apos;s status in this environment only.
      </p>
    </div>
  );
};
