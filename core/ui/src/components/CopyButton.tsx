import * as React from "react";
import { Check, Copy } from "lucide-react";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { Button, type ButtonProps } from "./Button";
import { IconButton, type IconButtonSize } from "./IconButton";

export interface CopyButtonProps {
  /** The text to copy. */
  value: string;
  /**
   * What is copied: names the button for assistive technology ("Copy Public
   * link") and the toast ("Public link copied"). Default "Value".
   */
  label?: string;
  /**
   * Visible text for a labelled button ("Copy link"). Omit for the icon-only
   * button.
   */
  text?: string;
  variant?: ButtonProps["variant"];
  /** Size of the icon-only button (a labelled button is a normal `sm` Button). */
  size?: IconButtonSize;
  disabled?: boolean;
  className?: string;
  /** Runs after the value reached the clipboard, not when the browser refused. */
  onCopied?: () => void;
}

/**
 * The copy-to-clipboard button: one toast wording, one failure path, and a
 * check mark for two seconds after a successful copy. Icon-only by default;
 * pass `text` for a labelled one.
 */
export function CopyButton({
  value,
  label = "Value",
  text,
  variant = "secondary",
  size = "md",
  disabled,
  className,
  onCopied,
}: CopyButtonProps): React.ReactElement {
  const { copy, copied } = useCopyToClipboard({ label });
  const copyValue = async () => {
    if (await copy(value)) onCopied?.();
  };
  const icon = copied ? (
    <Check aria-hidden className="size-3.5" />
  ) : (
    <Copy aria-hidden className="size-3.5" />
  );
  if (text === undefined) {
    return (
      <IconButton
        label={`Copy ${label}`}
        icon={icon}
        size={size}
        variant={variant}
        disabled={disabled}
        className={className}
        onClick={() => void copyValue()}
      />
    );
  }
  return (
    <Button
      variant={variant}
      size="sm"
      disabled={disabled}
      className={className}
      onClick={() => void copyValue()}
    >
      {icon}
      {copied ? "Copied" : text}
    </Button>
  );
}
