import React from "react";
import { Link } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import { countLabel, resolveRoute } from "@checkstack/common";
import { StorageApi, storageRoutes } from "@checkstack/storage-common";
import { Badge, QueryBoundary, formatBytes, linkClass } from "@checkstack/ui";

/** The Storage platform namespace of package archives (mirrors the backend). */
const SCRIPT_PACKAGES_NAMESPACE = "script-packages";

/**
 * Read-only summary of where packages are kept. The storage options, their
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
              className="flex flex-wrap items-center gap-2 text-sm"
              data-testid="package-storage-summary"
            >
              <span>Packages are stored in</span>
              <Badge variant="outline">
                {adapter?.displayName ??
                  (namespace?.activeAdapterId ? "a storage option that is not installed" : "no place yet")}
              </Badge>
              {namespace && (
                <span className="text-muted-foreground">
                  {countLabel({ count: namespace.objects, singular: "file" })}, {formatBytes(namespace.bytes)}
                </span>
              )}
            </div>
          );
        }}
      </QueryBoundary>
      <p className="text-sm text-muted-foreground">
        You choose the place for all files of Checkstack together.{" "}
        <Link
          className={linkClass}
          to={resolveRoute(storageRoutes.routes.home)}
        >
          Open storage settings
        </Link>
        .
      </p>
    </div>
  );
};
