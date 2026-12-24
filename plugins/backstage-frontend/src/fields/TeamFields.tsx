import React, { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { FieldKindValue } from "@checkstack/common";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import type {
  backstageGroupTeamsKind,
  backstageTeamKind,
} from "@checkstack/backstage-common";
import {
  Button,
  DeleteIconButton,
  FormError,
  Input,
  Panel,
} from "@checkstack/ui";

import { rowProblems, rowsOf, valueOf, type GroupTeamRow } from "./group-teams.logic";
import { TeamPicker } from "./TeamPicker";

/** The renderer of `field.custom(backstageTeamKind)`: one team, picked by name. */
export function TeamField({
  id,
  value,
  onChange,
  disabled,
  invalid,
  errorId,
}: FieldRendererProps<FieldKindValue<typeof backstageTeamKind>>): React.ReactElement {
  return (
    <TeamPicker
      id={id}
      value={value === undefined || value === "" ? null : value}
      onValueChange={(teamId) => onChange(teamId ?? undefined)}
      disabled={disabled}
      invalid={invalid}
      ariaDescribedBy={errorId}
    />
  );
}

/**
 * The renderer of `field.custom(backstageGroupTeamsKind)`: a Backstage group
 * and its Checkstack team per line. An unfinished line blocks the save, so
 * nothing the person started is dropped silently.
 */
export function GroupTeamsField({
  id,
  label,
  value,
  onChange,
  reportIssues,
  disabled,
  invalid,
}: FieldRendererProps<FieldKindValue<typeof backstageGroupTeamsKind>>): React.ReactElement {
  const [rows, setRows] = useState<GroupTeamRow[]>(() => rowsOf({ value }));
  const nextKey = useRef(0);
  const problems = useMemo(() => rowProblems({ rows }), [rows]);

  useEffect(() => {
    const first = problems.flatMap(({ group, team }) => [group, team]).find(Boolean);
    reportIssues?.(first === undefined ? [] : [{ path: [], message: first }]);
  }, [problems, reportIssues]);
  useEffect(() => () => reportIssues?.([]), [reportIssues]);

  const change = (next: GroupTeamRow[]) => {
    setRows(next);
    onChange(valueOf({ rows: next }));
  };
  const patch = (key: string, part: Partial<GroupTeamRow>) =>
    change(rows.map((row) => (row.key === key ? { ...row, ...part } : row)));

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <ul aria-label={label} className="space-y-3">
          {rows.map((row, index) => {
            const problem = problems[index];
            const groupError = invalid ? problem?.group : undefined;
            const teamError = invalid ? problem?.team : undefined;
            const groupId = index === 0 ? id : `${id}-${row.key}`;
            const name = row.group.trim() === "" ? `line ${index + 1}` : row.group;
            return (
              <Panel
                as="li"
                key={row.key}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
              >
                <div className="min-w-0 space-y-1">
                  <Input
                    id={groupId}
                    value={row.group}
                    onChange={(event) => patch(row.key, { group: event.target.value })}
                    placeholder="group:default/payments"
                    aria-label={`Backstage group, line ${index + 1}`}
                    invalid={groupError !== undefined}
                    aria-describedby={groupError ? `${groupId}-error` : undefined}
                    disabled={disabled}
                  />
                  <FormError id={`${groupId}-error`} live={false}>{groupError}</FormError>
                </div>
                <div className="col-span-2 row-start-2 min-w-0 space-y-1 sm:col-span-1 sm:row-start-auto">
                  <TeamPicker
                    value={row.teamId}
                    onValueChange={(teamId) => patch(row.key, { teamId })}
                    ariaLabel={`Checkstack team of ${name}`}
                    invalid={teamError !== undefined}
                    ariaDescribedBy={teamError ? `${groupId}-team-error` : undefined}
                    disabled={disabled}
                  />
                  <FormError id={`${groupId}-team-error`} live={false}>{teamError}</FormError>
                </div>
                <div className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto">
                  <DeleteIconButton
                    label={`Remove ${name}`}
                    disabled={disabled}
                    onClick={() => change(rows.filter((entry) => entry.key !== row.key))}
                  />
                </div>
              </Panel>
            );
          })}
        </ul>
      )}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        id={rows.length === 0 ? id : undefined}
        disabled={disabled}
        onClick={() => {
          nextKey.current += 1;
          change([...rows, { key: `new-${nextKey.current}`, group: "", teamId: null }]);
        }}
      >
        <Plus className="mr-2 h-4 w-4" />
        Add Backstage group
      </Button>
    </div>
  );
}
