import React from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import {
  Button,
  FormError,
  Input,
  Label,
  NumberInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TimeOfDayInput,
  Toggle,
} from "@checkstack/ui";
import {
  ROTATION_UNIT_LABELS,
  type Restriction,
  type RotationUnit,
} from "@checkstack/oncall-common";
import {
  describeDays,
  describeLayer,
  scheduleFieldAnchors,
  type LayerDraft,
} from "../schedule.logic";
import { UserPicker } from "./UserPicker";

const WEEKDAYS = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 7, label: "Sun" },
] as const;

const WEEKDAY_PRESET = [1, 2, 3, 4, 5];

export interface LayerEditorProps {
  layer: LayerDraft;
  index: number;
  count: number;
  error?: string;
  names: ReadonlyMap<string, string | null>;
  onChange: (patch: Partial<LayerDraft>) => void;
  onNamePicked: (userId: string, name: string) => void;
  onMove: (direction: "up" | "down") => void;
  onRemove: () => void;
}

/**
 * One rotation layer: who is in it, how often it hands over and, optionally,
 * the weekly windows it is limited to. The first layer has the highest
 * priority: it wins wherever it has coverage.
 */
export const LayerEditor: React.FC<LayerEditorProps> = ({
  layer,
  index,
  count,
  error,
  names,
  onChange,
  onNamePicked,
  onMove,
  onRemove,
}) => {
  const prefix = `layer-${layer.key}`;
  const nameOf = (userId: string): string => names.get(userId) ?? "Unknown person";
  const movePerson = (from: number, to: number) => {
    const next = [...layer.participants];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return;
    next.splice(to, 0, moved);
    onChange({ participants: next });
  };
  const setRestriction = (at: number, patch: Partial<Restriction>) =>
    onChange({
      restrictions: layer.restrictions.map((r, i) =>
        i === at ? { ...r, ...patch } : r,
      ),
    });

  return (
    <div
      id={scheduleFieldAnchors.layer(layer.key)}
      className="space-y-4 rounded-md border border-border bg-card p-4"
      data-testid="layer-editor"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {index === 0 ? "Highest priority" : `Priority ${index + 1}`}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Move ${layer.name || "layer"} up`}
            disabled={index === 0}
            onClick={() => onMove("up")}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Move ${layer.name || "layer"} down`}
            disabled={index === count - 1}
            onClick={() => onMove("down")}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Remove ${layer.name || "layer"}`}
            onClick={onRemove}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={`${prefix}-name`} required>
            Layer name
          </Label>
          <Input
            id={`${prefix}-name`}
            value={layer.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="Primary"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${prefix}-start`} required>
            Rotation starts
          </Label>
          <Input
            id={`${prefix}-start`}
            type="date"
            value={layer.startDate}
            onChange={(event) => onChange({ startDate: event.target.value })}
          />
        </div>
      </div>

      <div className="flex items-start gap-3">
        <Toggle
          id={`${prefix}-simultaneous`}
          checked={layer.simultaneous}
          onCheckedChange={(simultaneous) => onChange({ simultaneous })}
        />
        <div>
          <Label htmlFor={`${prefix}-simultaneous`}>
            Everyone on call together
          </Label>
          <p className="mt-1 text-xs text-muted-foreground">
            Nobody rotates: all the people below are on call at the same time.
          </p>
        </div>
      </div>

      {!layer.simultaneous && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-2">
            <Label htmlFor={`${prefix}-length`}>Rotate every</Label>
            <NumberInput
              id={`${prefix}-length`}
              value={layer.rotationLength}
              onChange={(value) => onChange({ rotationLength: value ?? 1 })}
              min={1}
              max={1000}
              integer
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${prefix}-unit`}>Unit</Label>
            <Select
              value={layer.rotationUnit}
              onValueChange={(unit) =>
                onChange({ rotationUnit: unit as RotationUnit })
              }
            >
              <SelectTrigger id={`${prefix}-unit`} aria-label="Rotation unit">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ROTATION_UNIT_LABELS) as RotationUnit[]).map(
                  (unit) => (
                    <SelectItem key={unit} value={unit}>
                      {ROTATION_UNIT_LABELS[unit]}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${prefix}-handoff`}>Handoff at</Label>
            <TimeOfDayInput
              id={`${prefix}-handoff`}
              value={layer.handoffTime}
              onChange={(handoffTime) =>
                onChange({ handoffTime: handoffTime ?? layer.handoffTime })
              }
            />
          </div>
        </div>
      )}

      <div className="grid gap-2">
        <Label>
          {layer.simultaneous ? "People on call" : "Rotation order"}
        </Label>
        {layer.participants.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nobody yet. Add the people who take turns.
          </p>
        ) : (
          <ol className="divide-y divide-border rounded-md border border-border">
            {layer.participants.map((userId, at) => (
              <li
                key={userId}
                className="flex items-center gap-2 px-3 py-1.5 text-sm"
              >
                <span className="w-5 text-xs text-muted-foreground">
                  {at + 1}
                </span>
                <span className="flex-1 truncate">{nameOf(userId)}</span>
                {!layer.simultaneous && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${nameOf(userId)} earlier`}
                      disabled={at === 0}
                      onClick={() => movePerson(at, at - 1)}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${nameOf(userId)} later`}
                      disabled={at === layer.participants.length - 1}
                      onClick={() => movePerson(at, at + 1)}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${nameOf(userId)}`}
                  onClick={() =>
                    onChange({
                      participants: layer.participants.filter(
                        (p) => p !== userId,
                      ),
                    })
                  }
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ol>
        )}
        <UserPicker
          id={`${prefix}-add-person`}
          aria-label={`Add a person to ${layer.name || "the layer"}`}
          value={undefined}
          excludeIds={new Set(layer.participants)}
          knownNames={names}
          onChange={(userId, name) => {
            if (!userId) return;
            if (name) onNamePicked(userId, name);
            onChange({ participants: [...layer.participants, userId] });
          }}
        />
      </div>

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label>Only on call during</Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              onChange({
                restrictions: [
                  ...layer.restrictions,
                  { days: WEEKDAY_PRESET, start: "09:00", end: "17:00" },
                ],
              })
            }
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add window
          </Button>
        </div>
        {layer.restrictions.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No limit: the layer is on call around the clock. Add a window for
            business hours or nights and weekends.
          </p>
        ) : (
          <div className="space-y-2">
            {layer.restrictions.map((restriction, at) => (
              <div
                key={at}
                className="flex flex-wrap items-center gap-3 rounded-md border border-border p-2"
              >
                <div
                  role="group"
                  aria-label={`Days of window ${at + 1}`}
                  className="flex gap-1"
                >
                  {WEEKDAYS.map(({ day, label }) => {
                    const on = restriction.days.includes(day);
                    return (
                      <Button
                        key={day}
                        type="button"
                        size="sm"
                        variant={on ? "secondary" : "ghost"}
                        aria-pressed={on}
                        onClick={() =>
                          setRestriction(at, {
                            days: on
                              ? restriction.days.filter((d) => d !== day)
                              : [...restriction.days, day].toSorted(
                                  (a, b) => a - b,
                                ),
                          })
                        }
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <TimeOfDayInput
                    value={restriction.start}
                    onChange={(start) =>
                      setRestriction(at, { start: start ?? restriction.start })
                    }
                  />
                  <span className="text-muted-foreground">to</span>
                  <TimeOfDayInput
                    value={restriction.end}
                    onChange={(end) =>
                      setRestriction(at, { end: end ?? restriction.end })
                    }
                  />
                </div>
                <span className="text-xs text-muted-foreground">
                  {describeDays({ days: restriction.days })}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  aria-label={`Remove window ${at + 1}`}
                  onClick={() =>
                    onChange({
                      restrictions: layer.restrictions.filter(
                        (_, i) => i !== at,
                      ),
                    })
                  }
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {describeLayer({ layer })}
      </p>
      <FormError>{error}</FormError>
    </div>
  );
};
