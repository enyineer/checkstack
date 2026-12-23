import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@checkstack/ui";
import React from "react";
import { CheckCircle2, Circle, XCircle } from "lucide-react";
import type { OutcomeCheck } from "@checkstack/automation-common";
import { outcomeCheckSteps } from "./event-check.logic";

/**
 * The outcome gate of an outcome trigger in "Check an event": Target ->
 * Outcome -> Trigger when, then (for first / all) a per-member verdict table.
 * The filter and conditions follow in the generic explanation items.
 */
export const OutcomeCheckView: React.FC<{ check: OutcomeCheck }> = ({ check }) => {
  const steps = outcomeCheckSteps(check);
  const members = check.members ?? [];
  return (
    <div className="space-y-2 rounded border border-border bg-card p-2">
      <ol className="space-y-1" aria-label="Outcome checks">
        {steps.map((step) => {
          const Icon =
            step.passed === true ? CheckCircle2 : step.passed === false ? XCircle : Circle;
          return (
            <li key={step.label} className="flex items-start gap-2 text-xs">
              <Icon
                aria-label={
                  step.passed === true ? "Passes" : step.passed === false ? "Fails" : "Info"
                }
                className={
                  step.passed === true
                    ? "mt-0.5 h-3.5 w-3.5 shrink-0 text-success"
                    : step.passed === false
                      ? "mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive"
                      : "mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                }
              />
              <span>
                <span className="font-medium">{step.label}</span>{" "}
                <span className="text-muted-foreground">{step.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {members.length > 0 && (
        <Table density="compact" scrollAriaLabel="Targeted members">
          <caption className="sr-only">Targeted members</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Holds</TableHead>
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow key={member.instanceId}>
                <TableCell>{member.name ?? "Unknown member"}</TableCell>
                <TableCell>
                  {member.holds === undefined ? "?" : member.holds ? "yes" : "no"}
                </TableCell>
                <TableCell className="text-muted-foreground">{member.reason}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
};
