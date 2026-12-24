import React, { useState } from "react";
import { userFacingErrorText, doneText } from "@checkstack/common";
import {
  Button,
  DeleteIconButton,
  DateTimePicker,
  FormError,
  Label,
  useConfirm,
  FormGrid,
  FormRow,
  formatWeekdayDateTime,
  Panel,
  EmptyHint,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { OncallApi } from "../api";
import type { ScheduleOverride } from "@checkstack/oncall-common";
import {
  OVERRIDE_PRESETS,
  overrideIssue,
  overrideRange,
} from "../schedule.logic";
import { UserPicker } from "./UserPicker";

/** In the viewer's own zone, like the date fields below. */
const formatRange = ({ start, end }: { start: Date; end: Date }): string =>
  `${formatWeekdayDateTime({ value: start })} to ${formatWeekdayDateTime({ value: end })}`;

/**
 * Overrides: one person on call for a period instead of the rotation. Quick
 * add covers the common "I need someone from now for N hours"; a custom range
 * covers a planned swap. Changes apply right away (not part of the draft).
 */
export const OverridesSection: React.FC<{
  scheduleId: string;
  overrides: readonly ScheduleOverride[];
  names: ReadonlyMap<string, string | null>;
  onNamePicked: (userId: string, name: string) => void;
}> = ({ scheduleId, overrides, names, onNamePicked }) => {
  const client = usePluginClient(OncallApi);
  const confirm = useConfirm();
  const [userId, setUserId] = useState<string | null>(null);
  const [start, setStart] = useState<Date | null>(null);
  const [end, setEnd] = useState<Date | null>(null);
  const [attempted, setAttempted] = useState(false);

  const add = client.addOverride.useGatedMutation({
    toast: { ok: doneText({ thing: "Override", done: "created" }), fail: "Could not create the override" },
    gateInput: { scheduleId },
    onSuccess: () => {
      setUserId(null);
      setStart(null);
      setEnd(null);
      setAttempted(false);
    },
  });
  const remove = client.removeOverride.useGatedMutation({
    toast: { ok: doneText({ thing: "Override", done: "deleted" }), fail: "Could not delete the override" },
    gateInput: { scheduleId },
  });

  const issueOf = ({ start: from, end: to }: { start: Date | null; end: Date | null }) =>
    overrideIssue({
      userId: userId ?? undefined,
      start: from ?? undefined,
      end: to ?? undefined,
    });
  const submit = ({
    from,
    to,
  }: {
    from: Date | null;
    to: Date | null;
  }) => {
    setAttempted(true);
    if (issueOf({ start: from, end: to }) !== null) return;
    if (!userId || !from || !to) return;
    add.mutate({ scheduleId, userId, start: from, end: to });
  };
  const issue = attempted ? issueOf({ start, end }) : null;
  const nameOf = (id: string) => names.get(id) ?? "Unknown person";

  if (!add.allowed && !add.accessLoading && overrides.length === 0) {
    return (
      <EmptyHint>No upcoming overrides.</EmptyHint>
    );
  }

  return (
    <div className="space-y-4">
      {overrides.length === 0 ? (
        <EmptyHint>
          No upcoming overrides. The rotation applies as planned.
        </EmptyHint>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {overrides.map((override) => (
            <li
              key={override.id}
              className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm"
            >
              <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
              <span className="block truncate font-medium">{nameOf(override.userId)}</span>
              <span className="text-muted-foreground">
                {formatRange({
                  start: override.start,
                  end: override.end,
                })}
              </span>
              </div>
              {remove.allowed && (
                <DeleteIconButton
                  type="button"
                  size="sm"
                  label={`Delete the override for ${nameOf(override.userId)}`}
                  disabled={remove.isPending}
                  onClick={async () => {
                    const ok = await confirm.confirmDelete({
                      type: "override",
                      name: `the override for ${nameOf(override.userId)}`,
                      loses: "The rotation applies again for this period.",
                    });
                    if (ok)
                      remove.mutate({ scheduleId, overrideId: override.id });
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {add.allowed && (
        <Panel padding="lg" className="space-y-3">
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor="oc-override-user" required>
              Who covers
            </Label>
            <UserPicker
              id="oc-override-user"
              value={userId}
              knownNames={names}
              onChange={(id, name) => {
                setUserId(id);
                if (id && name) onNamePicked(id, name);
              }}
              invalid={Boolean(issue) && !userId}
            />
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Label>Starting now, for</Label>
            <div className="flex flex-wrap gap-2">
              {OVERRIDE_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={add.isPending}
                  onClick={() => {
                    const range = overrideRange({
                      start: new Date(),
                      durationMs: preset.ms,
                    });
                    setStart(range.start);
                    setEnd(range.end);
                    submit({ from: range.start, to: range.end });
                  }}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>
          <FormGrid>
            <FormRow label="Or from">
              <DateTimePicker value={start} onValueChange={setStart} />
            </FormRow>
            <FormRow label="Until">
              <DateTimePicker value={end} onValueChange={setEnd} minDate={start ?? undefined} />
            </FormRow>
          </FormGrid>
          <FormError>
            {issue ??
              (add.error
                ? userFacingErrorText({
                    error: add.error,
                    fallback: "Could not create the override.",
                  })
                : undefined)}
          </FormError>
          <Button
            type="button"
            disabled={add.isPending}
            onClick={() => submit({ from: start, to: end })}
          >
            Create override
          </Button>
        </Panel>
      )}
    </div>
  );
};
