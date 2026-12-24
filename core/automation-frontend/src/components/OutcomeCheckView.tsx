import React from "react";
import { DataTable, type ListColumns } from "@checkstack/ui";
import type { OutcomeCheck } from "@checkstack/automation-common";

type Member = NonNullable<OutcomeCheck["members"]>[number];

const COLUMNS: ListColumns<Member> = {
  name: { nameOf: "System", text: (member) => member.name ?? "A system you cannot see", width: "10rem" },
  facts: [
    {
      id: "affected",
      header: "Affected",
      priority: "high",
      card: true,
      width: "6rem",
      cell: ({ holds }) => (holds === undefined ? "Not known" : holds ? "Yes" : "No"),
    },
    {
      id: "why",
      header: "Why it counts",
      priority: "high",
      card: true,
      width: "12rem",
      cell: ({ reason }) => <span className="text-muted-foreground">{reason}</span>,
    },
  ],
};

/**
 * For a trigger that counts its systems (the first of them, or all): each
 * system and whether it is affected. What the trigger decided from it is in
 * the explanation items next to this list.
 */
export const OutcomeCheckView: React.FC<{ check: OutcomeCheck }> = ({ check }) => {
  const members = check.members ?? [];
  if (members.length === 0) return null;
  return (
    <DataTable
      data={members}
      columns={COLUMNS}
      noun={{ singular: "chosen system", plural: "chosen systems" }}
      getRowId={(member) => member.instanceId}
      searchable={false}
      sortable={false}
    />
  );
};
