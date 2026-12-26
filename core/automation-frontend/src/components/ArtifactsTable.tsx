import React from "react";
import { Link } from "react-router";
import { Info } from "lucide-react";
import {
  DataTable,
  DateTimeText,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  NoValue,
  StatusBadge,
  standaloneLinkClass,
  timeColumn,
  type ListColumns,
} from "@checkstack/ui";
import type { ArtifactKeyDisplay, ArtifactRow } from "../pages/artifacts.logic";
import { ArtifactDataView } from "./ArtifactDataView";

const KeyCell: React.FC<{ display: ArtifactKeyDisplay }> = ({ display }) => {
  if (display.kind === "link") {
    return (
      <Link to={display.href} className={standaloneLinkClass}>
        {display.label}
      </Link>
    );
  }
  if (display.kind === "text") {
    return <span className="[overflow-wrap:anywhere]">{display.text}</span>;
  }
  return <NoValue />;
};

const StateCell: React.FC<{ row: ArtifactRow }> = ({ row }) => (
  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <StatusBadge status="neutral" size="sm" label={row.state === "open" ? "Open" : "Closed"} />
    {row.closedAt && (
      <span className="text-xs text-muted-foreground">
        <DateTimeText value={row.closedAt} mode="relative" />
      </span>
    )}
  </span>
);

/**
 * The list of results: status with closed time, what it is, what it is about
 * (a system links to its page), created time and the run. "Show details" opens
 * what the step returned.
 */
export const ArtifactsTable: React.FC<{ rows: readonly ArtifactRow[] }> = ({
  rows,
}) => {
  const [openId, setOpenId] = React.useState<string>();
  const open = rows.find((row) => row.id === openId);

  const columns: ListColumns<ArtifactRow> = {
    status: { cell: (row) => <StateCell row={row} />, width: "10rem" },
    name: { nameOf: "What", text: (row) => row.typeLabel },
    facts: [
      {
        id: "about",
        header: "About",
        priority: "high",
        card: true,
        width: "12rem",
        cell: (row) => <KeyCell display={row.key} />,
      },
      timeColumn({ id: "created", header: "Created", value: (row) => row.createdAt }),
    ],
    actions: (row) => ({
      primary: { label: "Show details", icon: Info, onClick: () => setOpenId(row.id) },
      controls: (
        <Link to={row.runHref} className={`${standaloneLinkClass} whitespace-nowrap`}>
          Open run
        </Link>
      ),
    }),
  };

  return (
    <>
      <DataTable
        data={[...rows]}
        columns={columns}
        noun={{ singular: "result", plural: "results" }}
        getRowId={(row) => row.id}
        surface="flush"
        // One page of a longer list: searching or sorting would only cover it.
        searchable={false}
        sortable={false}
      />
      <Dialog open={open !== undefined} onOpenChange={(next) => !next && setOpenId(undefined)}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{open?.typeLabel ?? "Result"}</DialogTitle>
            <DialogDescription>What the step returned.</DialogDescription>
          </DialogHeader>
          {open && <ArtifactDataView data={open.data} schema={open.schema} />}
          <DialogFooter>
            <DialogCancel onClick={() => setOpenId(undefined)}>Close</DialogCancel>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
