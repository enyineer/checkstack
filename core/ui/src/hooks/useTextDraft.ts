import { useCallback, useState } from "react";
import { isDeepEqual } from "./useEditorForm";

/**
 * The text of an input whose stored value is something else (a number, a list
 * of phrases). Every keystroke stores the parsed value, but the input keeps
 * showing what was typed: "99." stays "99." although it is stored as 99. The
 * typed text is shown only while it still means the stored value, so an undo,
 * a discard or another record replaces it.
 *
 * ```tsx
 * const input = useTextDraft({ value, toText, parse, onChange });
 * <Input value={input.text} onChange={(event) => input.setText(event.target.value)} />
 * ```
 */
export function useTextDraft<T>({
  value,
  toText,
  parse,
  onChange,
}: {
  value: T;
  toText: (value: T) => string;
  parse: (text: string) => T;
  onChange: (value: T) => void;
}): {
  text: string;
  setText: (text: string) => void;
  /** Show the stored value again, e.g. on blur. */
  settle: () => void;
} {
  const [draft, setDraft] = useState<string>();
  return {
    text: draft !== undefined && isDeepEqual(parse(draft), value) ? draft : toText(value),
    setText: (text) => {
      setDraft(text);
      onChange(parse(text));
    },
    settle: useCallback(() => setDraft(undefined), []),
  };
}
