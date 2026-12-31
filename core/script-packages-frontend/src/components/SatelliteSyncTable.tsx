import React from "react";
import { DataTable, type ListColumns } from "@checkstack/ui";
import type { SatelliteSyncRow } from "@checkstack/script-packages-common";
import { hostSyncStatusWord, satelliteSyncKind } from "../pages/status-display";

/** Whether each satellite has the installed packages. */
export function SatelliteSyncTable({
  rows,
}: {
  rows: readonly SatelliteSyncRow[];
}): React.ReactElement {
  const columns: ListColumns<SatelliteSyncRow> = {
    name: { text: (row) => row.satelliteName ?? "Unknown satellite" },
    status: {
      sortValue: (row) => hostSyncStatusWord(row.status),
      value: (row) => ({
        status: satelliteSyncKind(row.status),
        word: hostSyncStatusWord(row.status),
      }),
      width: "10rem",
    },
  };
  return (
    <DataTable
      noun={{ singular: "satellite", plural: "satellites" }}
      data={[...rows]}
      columns={columns}
      getRowId={(row) => row.satelliteId}
      surface={false}
    />
  );
}
