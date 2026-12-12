import { TableScroller } from "@checkstack/ui";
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
        <TableScroller label="Targeted members">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Targeted members</caption>
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className="font-medium">Member</th>
                <th scope="col" className="font-medium">Holds</th>
                <th scope="col" className="font-medium">Why</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.instanceId} className="border-t border-border">
                  <td className="py-0.5 pr-2">{member.name ?? member.instanceId}</td>
                  <td className="py-0.5 pr-2">
                    {member.holds === undefined ? "?" : member.holds ? "yes" : "no"}
                  </td>
                  <td className="py-0.5 text-muted-foreground">{member.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroller>
      )}
    </div>
  );
};
