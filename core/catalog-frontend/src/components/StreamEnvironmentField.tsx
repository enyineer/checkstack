import React, { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import {
  buildEnvironmentChoices,
  fromEnvironmentSelectValue,
  NO_STREAM_ENVIRONMENT,
  toEnvironmentSelectValue,
} from "./stream-environment.logic";

export interface StreamEnvironmentFieldProps {
  /** The stream's environment id; `null` = every environment. */
  value: string | null;
  onChange: (environmentId: string | null) => void;
  disabled?: boolean;
  /** DOM id of the select trigger (label association). */
  id?: string;
}

/**
 * Environment field of the log, metric and trace stream editors. One shared
 * component so the three editors cannot drift: the catalog owns environments,
 * the stream plugins already depend on it. A stream with an environment shows
 * under that environment in the log, metric and trace lists; a stream without one shows under every
 * environment. Renders nothing while the instance has no environments and the
 * stream has none either.
 */
export const StreamEnvironmentField: React.FC<StreamEnvironmentFieldProps> = ({
  value,
  onChange,
  disabled,
  id = "stream-environment",
}) => {
  const client = usePluginClient(CatalogApi);
  // A form field: with no ready environment list it offers no choices.
  const data = readyData(client.listEnvironments.useGatedQuery({}));
  const choices = useMemo(
    () =>
      buildEnvironmentChoices({ environments: data ?? [], currentId: value }),
    [data, value],
  );
  if (choices.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Environment</Label>
      <Select
        value={toEnvironmentSelectValue({ environmentId: value })}
        onValueChange={(next) =>
          onChange(fromEnvironmentSelectValue({ value: next }))
        }
        disabled={disabled}
      >
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_STREAM_ENVIRONMENT}>All environments</SelectItem>
          {choices.map((choice) => (
            <SelectItem key={choice.id} value={choice.id}>
              {choice.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        With an environment, this stream is shown only there. Without one, it is
        shown for every environment.
      </p>
    </div>
  );
};
