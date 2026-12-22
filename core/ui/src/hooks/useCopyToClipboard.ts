import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../components/ToastProvider";

/**
 * Write text to the clipboard. Resolves `true` on success and `false` when the
 * clipboard is missing or refuses the write (an insecure context, a denied
 * permission). Pure and injectable so it can be tested without a browser.
 */
export async function copyText({
  text,
  clipboard,
}: {
  text: string;
  /** Defaults to the browser clipboard; `null` means "none available". */
  clipboard?: Pick<Clipboard, "writeText"> | null;
}): Promise<boolean> {
  const target = clipboard === undefined ? globalThis.navigator?.clipboard : clipboard;
  if (!target) return false;
  try {
    await target.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export interface UseCopyToClipboardOptions {
  /** What is copied, for the toast: `"Public link"` -> "Public link copied". Default "Value". */
  label?: string;
  /** How long `copied` stays true. Default 2000ms. */
  resetMs?: number;
}

export interface UseCopyToClipboardResult {
  /** Copy `value`, toast the outcome, flip `copied`. Resolves whether it worked. */
  copy: (value: string) => Promise<boolean>;
  /** True for `resetMs` after a successful copy (swap the icon for a check). */
  copied: boolean;
}

/**
 * The ONE clipboard path of the UI: the same success toast ("<label> copied"),
 * the same failure toast, and a short-lived `copied` flag. Use it (or
 * `CopyButton` / `CopyableValue`) instead of calling `navigator.clipboard`
 * yourself (guard: `raw-clipboard`).
 */
export function useCopyToClipboard({
  label = "Value",
  resetMs = 2000,
}: UseCopyToClipboardOptions = {}): UseCopyToClipboardResult {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(
    async (value: string) => {
      const ok = await copyText({ text: value });
      if (ok) {
        toast.success(`${label} copied`);
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), resetMs);
      } else {
        toast.error("Couldn't copy to clipboard");
      }
      return ok;
    },
    [label, resetMs, toast],
  );

  return { copy, copied };
}
