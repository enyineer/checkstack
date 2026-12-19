import React from "react";
import { Link } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { StorageApi, storageRoutes } from "@checkstack/storage-common";
import { Badge, QueryBoundary, formatBytes } from "@checkstack/ui";

/** The Storage platform namespace of package archives (mirrors the backend). */
const SCRIPT_PACKAGES_NAMESPACE = "script-packages";

/**
 * Read-only summary of where package archives are kept. The adapters, their
 * settings, moves and clean-up are managed in Settings > Storage (admins);
 * this card only answers "where are my packages stored and how big is it".
 * The read is gated by the storage read rule: a viewer without it sees the
 * pointer but no numbers.
 */
export const PackageStorageSummary: React.FC = () => {
  const client = usePluginClient(StorageApi);
  const overviewRead = client.getOverview.useGatedQuery();

  return (
    <div className="space-y-3">
      <QueryBoundary query={overviewRead} resource="storage">
        {(overview) => {
          const namespace = overview.namespaces.find(
            (entry) => entry.id === SCRIPT_PACKAGES_NAMESPACE,
          );
          const adapter = overview.adapters.find(
            (entry) => entry.id === namespace?.activeAdapterId,
          );
          return (
            <div
              className="flex flex-wrap items-center gap-2"
              data-testid="package-storage-summary"
            >
              <span>Package archives are stored on</span>
              <Badge variant="outline">
                {adapter?.displayName ??
                  (namespace?.activeAdapterId ? "an unknown adapter" : "no adapter")}
              </Badge>
              {namespace && (
                <span className="text-muted-foreground">
                  {namespace.objects} archive(s), {formatBytes(namespace.bytes)}
                </span>
              )}
            </div>
          );
        }}
      </QueryBoundary>
      <p className="text-muted-foreground">
        Where archives live, moving them to another adapter and cleaning up
        unused ones are managed with the other platform storage.{" "}
        <Link
          className="text-primary underline"
          to={resolveRoute(storageRoutes.routes.home)}
        >
          Open storage settings
        </Link>
        .
      </p>
    </div>
  );
};
