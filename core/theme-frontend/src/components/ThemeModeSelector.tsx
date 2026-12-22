import React from "react";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { SegmentedControl, type Theme } from "@checkstack/ui";
import { THEME_MODES } from "./theme-mode.logic";

/**
 * Icon per mode. Imported directly rather than via `DynamicIcon`: that resolves
 * names through a lazily-loaded registry of the whole lucide set, which is the
 * wrong trade for three fixed icons in a control that must paint immediately.
 */
export const THEME_MODE_ICONS: Record<Theme, LucideIcon> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

interface ThemeModeSelectorProps {
  value: Theme;
  onChange: (theme: Theme) => void;
  disabled?: boolean;
}

/**
 * Segmented Light / Dark / Auto control.
 *
 * A segmented control rather than the previous two-state switch, because the
 * choice genuinely has three values. A switch can only ever write `light` or
 * `dark`, which is what made "Auto" unreachable once a user had touched it -
 * the preference was persisted as `system` but no control could express it.
 *
 * A kit `SegmentedControl` (a group of toggle buttons with `aria-pressed`).
 */
export const ThemeModeSelector: React.FC<ThemeModeSelectorProps> = ({
  value,
  onChange,
  disabled = false,
}) => (
  <SegmentedControl
    ariaLabel="Theme"
    size="sm"
    value={value}
    onValueChange={onChange}
    options={THEME_MODES.map((mode) => {
      const Icon = THEME_MODE_ICONS[mode.value];
      return {
        value: mode.value,
        label: mode.label,
        icon: <Icon />,
        disabled,
      };
    })}
  />
);
