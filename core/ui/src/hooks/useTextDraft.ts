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
 * import { useState } from "react";
 * import { Input, useTextDraft } from "@checkstack/ui";
 *
 * function PortField() {
 *   const [port, setPort] = useState<number | undefined>(443);
 *   const input = useTextDraft({
 *     value: port,
 *     toText: (value) => (value === undefined ? "" : String(value)),
 *     parse: (text) => (text === "" ? undefined : Number(text)),
 *     onValueChange: setPort,
 *   });
 *   return <Input value={input.text} onChange={(event) => input.setText(event.target.value)} />;
 * }
 * ```
 */
export function useTextDraft<T>({
  value,
  toText,
  parse,
  onValueChange,
}: {
  value: T;
  toText: (value: T) => string;
  parse: (text: string) => T;
  onValueChange: (value: T) => void;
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
      onValueChange(parse(text));
    },
    settle: useCallback(() => setDraft(undefined), []),
  };
}
