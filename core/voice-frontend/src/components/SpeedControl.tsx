import React from "react";
import type { SpeechSpeedRange } from "@checkstack/voice-common";
import {
  FormRow,
  SaveChangesButton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";

/** The steps of the list, in percent. */
const STEP = 5;

/** "Normal", else "90 % speed". */
export function speedLabel(speed: number): string {
  const percent = Math.round(speed * 100);
  return percent === 100 ? "Normal" : `${percent} % speed`;
}

/** What is spoken differently while no speed is chosen, as a sentence. */
export function languageSpeedHint(
  byLanguage: Record<string, number>,
): string | undefined {
  const names = new Intl.DisplayNames(undefined, { type: "language" });
  const parts = Object.entries(byLanguage).map(
    ([language, speed]) =>
      `${names.of(language) ?? language} is spoken at ${speedLabel(speed)}`,
  );
  return parts.length === 0
    ? undefined
    : `Until you choose a speed, ${parts.join(" and ")}.`;
}

/** The speeds the list offers, plus the current one when it is between two steps. */
export function speedChoices({
  range,
  current,
}: {
  range: SpeechSpeedRange;
  current: number;
}): number[] {
  const choices = new Set<number>([current]);
  const first = Math.ceil(Math.round(range.min * 100) / STEP) * STEP;
  for (let p = first; p <= Math.round(range.max * 100); p += STEP) {
    choices.add(p / 100);
  }
  return [...choices].toSorted((a, b) => a - b);
}

/**
 * The speed chosen in the list but not saved yet: the preview speaks with it,
 * and "Save changes" keeps it.
 */
export function useSpeedDraft({
  saved,
  byLanguage = {},
}: {
  saved: number;
  /** Defaults that differ by language: any choice then replaces them. */
  byLanguage?: Record<string, number>;
}) {
  const [draft, setDraft] = React.useState<number | undefined>();
  const dirty =
    draft !== undefined &&
    (draft !== saved || Object.keys(byLanguage).length > 0);
  return { speed: draft ?? saved, dirty, setSpeed: setDraft };
}

export function SpeedControl({
  id,
  range,
  speed,
  dirty,
  disabled,
  hint,
  onChange,
  onSave,
}: {
  /** DOM id and test id of the list. */
  id: string;
  range: SpeechSpeedRange;
  speed: number;
  dirty: boolean;
  disabled: boolean;
  hint?: string;
  onChange: (speed: number) => void;
  onSave: () => void;
}): React.ReactElement {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <FormRow
        label="Speed"
        htmlFor={id}
        hint={hint}
        className={hint ? "w-full" : "w-44 max-w-full"}
      >
        <Select
          value={String(speed)}
          onValueChange={(next) => onChange(Number(next))}
          disabled={disabled}
        >
          <SelectTrigger id={id} data-testid={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {speedChoices({ range, current: speed }).map((choice) => (
              <SelectItem key={choice} value={String(choice)}>
                {speedLabel(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormRow>
      {dirty && (
        <SaveChangesButton dirty={dirty} onSave={onSave} pending={disabled} />
      )}
    </div>
  );
}
