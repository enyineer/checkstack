import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { organizationDefaultEnvironmentId } from "./environment-scope.logic";

/** Select item value for "no default" (an item cannot use an empty string). */
const NONE = "__none__";

/**
 * Picker for the organization's default environment: the environment the app
 * pre-selects for everyone who has not chosen their own default (the top bar
 * picker, kiosk and wall views included).
 *
 * Gated by the contract: `setDefaultEnvironment` deliberately needs the GLOBAL
 * environment manage rule (a team grant on one environment must not change
 * everyone's default), so `useGatedMutation` derives the same verdict and the
 * card renders nothing for anyone the backend would reject.
 */
export function OrganizationDefaultEnvironmentCard() {
  const client = usePluginClient(CatalogApi);
  // A settings picker: with no ready environment list there is nothing to
  // pick, so the card renders nothing (it shows no "empty" claim).
  const data = readyData(client.listEnvironments.useGatedQuery({}));
  const environments = useMemo(() => data ?? [], [data]);
  const sorted = useMemo(
    () => environments.toSorted((a, b) => a.name.localeCompare(b.name)),
    [environments],
  );
  const current = organizationDefaultEnvironmentId({ environments });

  const setDefault = client.setDefaultEnvironment.useGatedMutation({
    toast: { ok: "Default environment saved", fail: "Could not save the default environment" },
  });

  if (!setDefault.allowed || sorted.length === 0) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">
          Default environment
        </p>
        <p className="text-xs text-muted-foreground">
          Pre-selected in the top bar for everyone who has not chosen their own
          default. Wall and kiosk views use it too. Leave it empty to start on
          all environments.
        </p>
      </div>
      <Select
        value={current ?? NONE}
        onValueChange={(value) =>
          setDefault.mutate({ environmentId: value === NONE ? null : value })
        }
        disabled={setDefault.isPending}
      >
        <SelectTrigger
          className="w-[220px]"
          aria-label="Organization default environment"
        >
          <SelectValue placeholder="All environments" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>All environments</SelectItem>
          {sorted.map((environment) => (
            <SelectItem key={environment.id} value={environment.id}>
              {environment.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
