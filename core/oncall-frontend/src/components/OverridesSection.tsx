import React, { useState } from "react";
import { Trash2 } from "lucide-react";
import { extractErrorMessage } from "@checkstack/common";
import {
  Button,
  DateTimePicker,
  FormError,
  Label,
  useConfirm,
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

const formatRange = ({
  start,
  end,
  timeZone,
}: {
  start: Date;
  end: Date;
  timeZone: string;
}): string => {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${fmt.format(start)} to ${fmt.format(end)}`;
};

/**
 * Overrides: one person on call for a period instead of the rotation. Quick
 * add covers the common "I need someone from now for N hours"; a custom range
 * covers a planned swap. Changes apply right away (not part of the draft).
 */
export const OverridesSection: React.FC<{
  scheduleId: string;
  timeZone: string;
  overrides: readonly ScheduleOverride[];
  names: ReadonlyMap<string, string | null>;
  onNamePicked: (userId: string, name: string) => void;
}> = ({ scheduleId, timeZone, overrides, names, onNamePicked }) => {
  const client = usePluginClient(OncallApi);
  const confirm = useConfirm();
  const [userId, setUserId] = useState<string | undefined>();
  const [start, setStart] = useState<Date | undefined>();
  const [end, setEnd] = useState<Date | undefined>();
  const [attempted, setAttempted] = useState(false);

  const add = client.addOverride.useGatedMutation({
    toast: { ok: "Override added", fail: "Failed to add the override" },
    gateInput: { scheduleId },
    onSuccess: () => {
      setUserId(undefined);
      setStart(undefined);
      setEnd(undefined);
      setAttempted(false);
    },
  });
  const remove = client.removeOverride.useGatedMutation({
    toast: { ok: "Override removed", fail: "Failed to remove the override" },
    gateInput: { scheduleId },
  });

  const submit = ({
    from,
    to,
  }: {
    from: Date | undefined;
    to: Date | undefined;
  }) => {
    setAttempted(true);
    if (overrideIssue({ userId, start: from, end: to }) !== null) return;
    if (!userId || !from || !to) return;
    add.mutate({ scheduleId, userId, start: from, end: to });
  };
  const issue = attempted ? overrideIssue({ userId, start, end }) : null;
  const nameOf = (id: string) => names.get(id) ?? "Unknown person";

  if (!add.allowed && !add.accessLoading && overrides.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No upcoming overrides.</p>
    );
  }

  return (
    <div className="space-y-4">
      {overrides.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No upcoming overrides. The rotation applies as planned.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {overrides.map((override) => (
            <li
              key={override.id}
              className="flex items-center gap-3 px-3 py-2 text-sm"
            >
              <span className="font-medium">{nameOf(override.userId)}</span>
              <span className="flex-1 text-muted-foreground">
                {formatRange({
                  start: override.start,
                  end: override.end,
                  timeZone,
                })}
              </span>
              {remove.allowed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove the override for ${nameOf(override.userId)}`}
                  disabled={remove.isPending}
                  onClick={async () => {
                    const ok = await confirm({
                      title: "Remove override",
                      description:
                        "The rotation applies again for this period.",
                      confirmLabel: "Remove",
                      variant: "danger",
                    });
                    if (ok)
                      remove.mutate({ scheduleId, overrideId: override.id });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {add.allowed && (
        <div className="space-y-3 rounded-md border border-border bg-card p-4">
          <div className="grid gap-2">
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
          <div className="grid gap-2">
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
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>Or from</Label>
              <DateTimePicker value={start} onChange={setStart} />
            </div>
            <div className="grid gap-2">
              <Label>until</Label>
              <DateTimePicker value={end} onChange={setEnd} minDate={start} />
            </div>
          </div>
          <FormError>
            {issue ??
              (add.error
                ? extractErrorMessage(add.error, "Could not add the override.")
                : undefined)}
          </FormError>
          <Button
            type="button"
            disabled={add.isPending}
            onClick={() => submit({ from: start, to: end })}
          >
            Add override
          </Button>
        </div>
      )}
    </div>
  );
};
