import { useMemo } from "react";
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TimeOfDayInput,
  Toggle,
  FormGrid,
  FormRow,
} from "@checkstack/ui";
import type { DeliveryMode, TeamChannelSchedule } from "@checkstack/notification-common";
import { listTimeZones, MODE_LABEL } from "../deliverySchedule.logic";

const MODES: DeliveryMode[] = ["instant", "hourly", "daily"];

/** Instant or digest delivery and quiet hours of one team channel. */
export function TeamScheduleFields({
  schedule,
  onChange,
}: {
  schedule: TeamChannelSchedule;
  onChange: (schedule: TeamChannelSchedule) => void;
}) {
  const { quietHours } = schedule;
  const zones = useMemo(
    () => listTimeZones({ include: quietHours.timeZone }),
    [quietHours.timeZone],
  );
  const setQuiet = (patch: Partial<TeamChannelSchedule["quietHours"]>) =>
    onChange({ ...schedule, quietHours: { ...quietHours, ...patch } });

  return (
    <div className="space-y-4">
      <FormGrid>
        <FormRow label="Delivery">
          <Select
            value={schedule.mode}
            onValueChange={(mode) => onChange({ ...schedule, mode: mode as DeliveryMode })}
          >
            <SelectTrigger aria-label="Delivery">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {MODE_LABEL[mode]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
        {schedule.mode === "daily" && (
          <FormRow label="Send the daily digest at">
            <TimeOfDayInput
              value={schedule.dailyAt}
              onValueChange={(dailyAt) => {
                if (dailyAt) onChange({ ...schedule, dailyAt });
              }}
            />
          </FormRow>
        )}
      </FormGrid>
      <div className="flex items-center justify-between gap-3">
        <Label>Quiet hours</Label>
        <Toggle
          checked={quietHours.enabled}
          onCheckedChange={(enabled) => setQuiet({ enabled })}
          ariaLabel="Quiet hours"
        />
      </div>
      {quietHours.enabled && (
        <FormGrid>
          <FormRow label="From">
            <TimeOfDayInput
              value={quietHours.start}
              onValueChange={(start) => {
                if (start) setQuiet({ start });
              }}
            />
          </FormRow>
          <FormRow label="Until">
            <TimeOfDayInput
              value={quietHours.end}
              onValueChange={(end) => {
                if (end) setQuiet({ end });
              }}
            />
          </FormRow>
          <FormRow label="Time zone" className="sm:col-span-2">
            <Select value={quietHours.timeZone} onValueChange={(timeZone) => setQuiet({ timeZone })}>
              <SelectTrigger aria-label="Time zone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {zones.map((zone) => (
                  <SelectItem key={zone} value={zone}>
                    {zone}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
          <FormRow
            inline
            label="Always deliver critical alerts"
            htmlFor="team-critical-bypass"
            className="sm:col-span-2"
          >
            <Toggle
              id="team-critical-bypass"
              checked={quietHours.criticalBypass}
              onCheckedChange={(criticalBypass) => setQuiet({ criticalBypass })}
            />
          </FormRow>
        </FormGrid>
      )}
    </div>
  );
}
