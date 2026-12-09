import React from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import type { TeamRole } from "@checkstack/common";
import {
  offerableTeamRoles,
  teamRoleLabel,
  teamRoleSummary,
} from "../lib/team-roles.logic";

export interface TeamRolePickerProps {
  value: TeamRole | string;
  onChange: (role: TeamRole) => void;
  /**
   * Whether the caller may share (an Owner of the object, or an administrator).
   * Owner is only offered when true; a role the row already holds stays visible.
   */
  canShare: boolean;
  disabled?: boolean;
  /** Accessible name, e.g. "Role of Payments on Checkout". */
  ariaLabel: string;
  /** Show the selected role's one-line explanation under the control. */
  showSummary?: boolean;
  className?: string;
}

/**
 * The one team role picker: Viewer, Responder, Editor, Owner, each with a
 * one-line explanation in the list. Used by every surface that grants a team a
 * role (a system's Access section, the Teams page, the scope-to-team dialog),
 * so the wording and the Owner restriction cannot drift between them.
 */
export const TeamRolePicker: React.FC<TeamRolePickerProps> = ({
  value,
  onChange,
  canShare,
  disabled,
  ariaLabel,
  showSummary = false,
  className,
}) => {
  const options = offerableTeamRoles({ canShare, current: value });
  return (
    <div className={className}>
      <Select
        value={value}
        onValueChange={(next) => onChange(next as TeamRole)}
        disabled={disabled}
      >
        <SelectTrigger aria-label={ariaLabel} className="min-w-[8.5rem]">
          <SelectValue>{teamRoleLabel({ role: value })}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.role} value={option.role}>
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{option.label}</span>
                <span className="max-w-[16rem] whitespace-normal text-xs text-muted-foreground">
                  {option.summary}
                </span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {showSummary && (
        <p className="mt-1 text-xs text-muted-foreground">
          {teamRoleSummary({ role: value })}
        </p>
      )}
    </div>
  );
};
