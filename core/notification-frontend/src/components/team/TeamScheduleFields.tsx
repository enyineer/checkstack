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
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>Delivery</Label>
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
        </div>
        {schedule.mode === "daily" && (
          <div className="space-y-1">
            <Label>Send the daily digest at</Label>
            <TimeOfDayInput
              value={schedule.dailyAt}
              onChange={(dailyAt) => {
                if (dailyAt) onChange({ ...schedule, dailyAt });
              }}
            />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label>Quiet hours</Label>
        <Toggle
          checked={quietHours.enabled}
          onCheckedChange={(enabled) => setQuiet({ enabled })}
          aria-label="Quiet hours"
        />
      </div>
      {quietHours.enabled && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>From</Label>
            <TimeOfDayInput
              value={quietHours.start}
              onChange={(start) => {
                if (start) setQuiet({ start });
              }}
            />
          </div>
          <div className="space-y-1">
            <Label>Until</Label>
            <TimeOfDayInput
              value={quietHours.end}
              onChange={(end) => {
                if (end) setQuiet({ end });
              }}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Time zone</Label>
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
          </div>
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <span className="text-sm">Always deliver critical alerts</span>
            <Toggle
              checked={quietHours.criticalBypass}
              onCheckedChange={(criticalBypass) => setQuiet({ criticalBypass })}
              aria-label="Always deliver critical alerts"
            />
          </div>
        </div>
      )}
    </div>
  );
}
