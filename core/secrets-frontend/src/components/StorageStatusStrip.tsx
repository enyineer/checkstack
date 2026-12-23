import React from "react";
import { Link } from "react-router";
import { resolveRoute, loadErrorText } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  secretsContract,
  secretsRoutes,
  type BackendConfigDto,
} from "@checkstack/secrets-common";
import {
  Button,
  DynamicIcon,
  StatusGlyph,
  formatRelativeTime,
} from "@checkstack/ui";
import { activeBackendInfo, storageStatusLine } from "./secretsDisplay.logic";
import { backendIcon, storageStripAction } from "./backendSetup.logic";

const STRIP_CLASS =
  "flex scroll-mt-4 flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border bg-card px-3.5 py-2.5 text-sm";

/**
 * The one-line storage status under the page header ("Storage: Local
 * encrypted store, ready, checked 2 minutes ago") with a link to the storage
 * backend setup page ("Change backend", or "Edit settings" while the active
 * backend has settings). The link shows only to a caller who may change the
 * backend.
 *
 * A failed config read says so (with a retry) instead of loading forever; a
 * caller who may not read it gets no strip.
 */
export const StorageStatusStrip: React.FC<{
  read: GatedRead<BackendConfigDto>;
}> = ({ read }) => {
  const accessApi = useApi(accessApiRef);
  const change = accessApi.useProcedureAccess(secretsContract.setBackendConfig);
  if (read.state === "denied") return null;
  if (read.state === "error") {
    return (
      <section id="section-storage" aria-label="Storage" className={STRIP_CLASS}>
        <StatusGlyph status="nodata" size={10} />
        <span>
          <strong>Storage:</strong> {loadErrorText({ thing: "the storage status" })}
        </span>
        <div className="flex-1" />
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => void read.refetch()}
        >
          Retry
        </Button>
      </section>
    );
  }
  const config = readyData(read);
  const line = storageStatusLine({
    config,
    formatAgo: (date) => formatRelativeTime(date),
  });
  return (
    <section id="section-storage" aria-label="Storage" className={STRIP_CLASS}>
      <StatusGlyph status={line.status} size={10} />
      <DynamicIcon
        name={backendIcon({ backend: activeBackendInfo(config) })}
        className="h-4 w-4 text-muted-foreground"
      />
      <span>
        <strong>Storage:</strong> {line.backendLabel} · {line.state}
        {line.checked ? ` · ${line.checked}` : ""}
      </span>
      <div className="flex-1" />
      {config && change.allowed && (
        <Button asChild variant="link" size="sm">
          <Link to={resolveRoute(secretsRoutes.routes.backendSetup)}>
            {storageStripAction({ config })}
          </Link>
        </Button>
      )}
    </section>
  );
};
