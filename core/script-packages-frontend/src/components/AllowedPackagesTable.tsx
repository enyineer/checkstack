import React from "react";
import {
  DataTable,
  EmptyState,
  OnOffBadge,
  Toggle,
  type ListColumns,
} from "@checkstack/ui";
import type { PackageSpec } from "@checkstack/script-packages-common";

/**
 * The allowed packages: each in its one exact version, switched on or off and
 * removed. The switch and the remove button show only to a caller who may
 * change the list.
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
    facts: [
      {
        id: "enabled",
        header: "On or off",
        priority: "high",
        card: true,
        width: "7rem",
        sortValue: (pkg) => (pkg.enabled ? 0 : 1),
        filterValue: (pkg) => (pkg.enabled ? "on" : "off"),
        filterOptions: [
          { value: "on", label: "On" },
          { value: "off", label: "Off" },
        ],
        cell: (pkg) => <OnOffBadge on={pkg.enabled} size="sm" />,
      },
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
                ariaLabel={`Turn ${pkg.name} on or off`}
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
          description="Scripts can only import npm packages that are listed here. Search for one below."
        />
      }
    />
  );
}
