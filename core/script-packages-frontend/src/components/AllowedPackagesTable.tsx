import React from "react";
import {
  DataTable,
  EmptyState,
  Toggle,
  type ListColumns,
} from "@checkstack/ui";
import type { PackageSpec } from "@checkstack/script-packages-common";

/**
 * The allowlist: each package at its one pinned version, switched on or off
 * and removed. The switch and the remove button show only to a caller who may
 * change the allowlist.
 */
export function AllowedPackagesTable({
  packages,
  canToggle,
  canRemove,
  onToggle,
  onRemove,
}: {
  packages: readonly PackageSpec[];
  canToggle: boolean;
  canRemove: boolean;
  onToggle: (change: { name: string; enabled: boolean }) => void;
  onRemove: (name: string) => void;
}): React.ReactElement {
  const columns: ListColumns<PackageSpec> = {
    name: { text: (pkg) => pkg.name },
    status: {
      sortValue: (pkg) => (pkg.enabled ? "Enabled" : "Disabled"),
      filterValue: (pkg) => (pkg.enabled ? "enabled" : "disabled"),
      filterOptions: [
        { value: "enabled", label: "Enabled" },
        { value: "disabled", label: "Disabled" },
      ],
      value: (pkg) => ({
        status: pkg.enabled ? "up" : "paused",
        word: pkg.enabled ? "Enabled" : "Disabled",
      }),
    },
    facts: [
      {
        id: "version",
        header: "Version",
        priority: "high",
        card: true,
        width: "8rem",
        searchValue: (pkg) => pkg.version,
        sortValue: (pkg) => pkg.version,
        cell: (pkg) => <span className="font-mono">{pkg.version}</span>,
      },
    ],
    actions: (pkg) =>
      canToggle || canRemove
        ? {
            controls: canToggle ? (
              <Toggle
                ariaLabel={`Enable ${pkg.name}`}
                checked={pkg.enabled}
                onCheckedChange={(enabled) => onToggle({ name: pkg.name, enabled })}
              />
            ) : undefined,
            primary: canRemove
              ? { kind: "remove", onClick: () => onRemove(pkg.name) }
              : undefined,
          }
        : undefined,
  };
  return (
    <DataTable
      noun={{ singular: "package", plural: "packages" }}
      data={[...packages]}
      columns={columns}
      getRowId={(pkg) => pkg.name}
      defaultSort={{ columnId: "name", direction: "asc" }}
      surface={false}
      emptyState={
        <EmptyState
          embedded
          title="No packages yet"
          description="Scripts can only import packages you allow here. Add a package and a version above to make it available."
        />
      }
    />
  );
}
