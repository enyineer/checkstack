import * as React from "react";
import { cn, controlHeight, focusRing, touchTarget } from "../utils";

interface ColorPickerProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

// eslint-disable-next-line checkstack/porcelain-visual-rules -- where the native color input starts (it requires a #rrggbb value), not styling
const PICKER_START = "#000000";

/** `#RRGGBB` for a full or short hex text with or without "#"; nothing for anything else. */
function fullHex(value: string): string | undefined {
  const hex = value.startsWith("#") ? value : `#${value}`;
  if (/^#[0-9A-Fa-f]{6}$/.test(hex)) return hex;
  if (!/^#[0-9A-Fa-f]{3}$/.test(hex)) return undefined;
  return `#${[...hex.slice(1)].map((digit) => digit + digit).join("")}`;
}

/**
 * A color as a swatch that opens the system's picker, and as hex text. Without a
 * color the swatch is empty: black would be a color somebody chose.
 */
export const ColorPicker: React.FC<ColorPickerProps> = ({
  id,
  value,
  onValueChange,
  placeholder = "Default",
  className,
}) => {
  const colorInputRef = React.useRef<HTMLInputElement>(null);

  const color = fullHex(value);

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <button
        type="button"
        className={cn(focusRing, controlHeight, touchTarget, "w-8 shrink-0 overflow-hidden rounded border border-input transition-shadow", color === undefined && "border-dashed bg-card")}
        style={{ backgroundColor: color }}
        onClick={() => colorInputRef.current?.click()}
        aria-label="Pick color"
      />
      {/* Native picker driven by the swatch button above. It is a sibling,
          not a child, because a control must not be nested in a button. */}
      <input
        ref={colorInputRef}
        type="color"
        value={color ?? PICKER_START}
        onChange={(e) => onValueChange(e.target.value)}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
      />
      <input
        id={id}
        type="text"
        value={value || ""}
        onChange={(e) => onValueChange(e.target.value)}
        placeholder={placeholder}
        className={cn(focusRing, controlHeight, "flex w-full rounded border border-input bg-card px-2.5 py-1 text-sm font-mono placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50")}
      />
    </div>
  );
};

ColorPicker.displayName = "ColorPicker";
