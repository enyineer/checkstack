import * as React from "react";
import { cn, controlHeight, focusRing, touchTarget } from "../utils";

interface ColorPickerProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

// eslint-disable-next-line checkstack/porcelain-visual-rules -- user-chosen colour DATA (the native color input requires a #rrggbb value), not styling
const DEFAULT_COLOR = "#000000";

export const ColorPicker: React.FC<ColorPickerProps> = ({
  id,
  value,
  onValueChange,
  placeholder = DEFAULT_COLOR,
  className,
}) => {
  const colorInputRef = React.useRef<HTMLInputElement>(null);

  // Normalize hex color (add # if missing, ensure valid format for color input)
  const normalizedValue = React.useMemo(() => {
    if (!value) return DEFAULT_COLOR;
    const hex = value.startsWith("#") ? value : `#${value}`;
    // Validate hex format for the color input (must be #RRGGBB)
    if (/^#[0-9A-Fa-f]{6}$/.test(hex)) {
      return hex;
    }
    // Handle 3-character hex
    if (/^#[0-9A-Fa-f]{3}$/.test(hex)) {
      const r = hex[1];
      const g = hex[2];
      const b = hex[3];
      return `#${r}${r}${g}${g}${b}${b}`;
    }
    return DEFAULT_COLOR;
  }, [value]);

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <button
        type="button"
        className={cn(focusRing, controlHeight, touchTarget, "w-8 shrink-0 rounded border border-input overflow-hidden transition-shadow")}
        style={{ backgroundColor: normalizedValue }}
        onClick={() => colorInputRef.current?.click()}
        aria-label="Pick color"
      />
      {/* Native picker driven by the swatch button above. It is a sibling,
          not a child, because a control must not be nested in a button. */}
      <input
        ref={colorInputRef}
        type="color"
        value={normalizedValue}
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
