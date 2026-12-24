import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@checkstack/ui";
import React from "react";
import type { OutcomeCheck } from "@checkstack/automation-common";

/**
 * For a trigger that counts its systems (the first of them, or all): each
 * system and whether it is affected. What the trigger decided from it is in
 * the explanation items next to this table.
 */
export const OutcomeCheckView: React.FC<{ check: OutcomeCheck }> = ({ check }) => {
  const members = check.members ?? [];
  if (members.length === 0) return null;
  return (
    <div className="rounded border border-border bg-card p-2">
      <Table density="compact" scrollAriaLabel="Chosen systems">
        <caption className="sr-only">Chosen systems</caption>
        <TableHeader>
          <TableRow>
            <TableHead>System</TableHead>
            <TableHead>Affected</TableHead>
            <TableHead>Why it counts</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => (
            <TableRow key={member.instanceId}>
              <TableCell>{member.name ?? "A system you cannot see"}</TableCell>
              <TableCell>
                {member.holds === undefined ? "Not known" : member.holds ? "Yes" : "No"}
              </TableCell>
              <TableCell className="text-muted-foreground">{member.reason}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
