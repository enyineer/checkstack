import { useMemo } from "react";
import {
  readyData,
  usePluginClient,
  useReportDefaultEnvironment,
  useReportEnvironmentDirectory,
} from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { organizationDefaultEnvironmentId } from "./environment-scope.logic";

/**
 * Reports the organization's default environment to the global scope, and the
 * environments there are: the scope drops a chosen one that is gone, and
 * platform surfaces (Home's scope line) name environments through the list.
 *
 * Mounted through `ShellHeadlessSlot`, so it runs on every shell page including
 * kiosk and wall mode, where the top bar (and its environment picker) is not
 * rendered. The picker used to report the default and only did so once it had
 * mounted, so kiosk views ignored it.
 */
export function OrganizationDefaultEnvironmentReporter() {
  const catalogClient = usePluginClient(CatalogApi);
  // Gate-fused: guests hold no environment read rule by default, so the call
  // is skipped (it would only 403) and no default is reported.
  const data = readyData(catalogClient.listEnvironments.useGatedQuery({}));
  const environmentId = useMemo(
    () => organizationDefaultEnvironmentId({ environments: data ?? [] }),
    [data],
  );
  useReportEnvironmentDirectory({ environments: data });
  useReportDefaultEnvironment({ source: "organization", environmentId });
  return null;
}
