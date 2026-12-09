import { useMemo } from "react";
import {
  usePluginClient,
  useReportDefaultEnvironment,
} from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { organizationDefaultEnvironmentId } from "./environment-scope.logic";

/**
 * Reports the organization's default environment to the global scope.
 *
 * Mounted through `ShellHeadlessSlot`, so it runs on every shell page including
 * kiosk and wall mode, where the top bar (and its environment picker) is not
 * rendered. The picker used to report the default and only did so once it had
 * mounted, so kiosk views ignored it.
 */
export function OrganizationDefaultEnvironmentReporter() {
  const catalogClient = usePluginClient(CatalogApi);
  const { data } = catalogClient.listEnvironments.useQuery({});
  const environmentId = useMemo(
    () => organizationDefaultEnvironmentId({ environments: data ?? [] }),
    [data],
  );
  useReportDefaultEnvironment({ source: "organization", environmentId });
  return null;
}
