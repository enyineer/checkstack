import { useMemo, useState } from "react";
import {
  SettingsPageLayout,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection,
  Toggle,
  cn,
  useTheme,
  useToast,
  withToast,
  type Theme,
  Label,
} from "@checkstack/ui";
import {
  SettingsContributedSections,
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { ThemeApi } from "@checkstack/theme-common";
import { ThemeModeSelector } from "./ThemeModeSelector";
import { buildTimeZoneOptions } from "./time-zone-options.logic";
import { useUiPreferences } from "../hooks/useUiPreferences";

const DENSITIES = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
] as const;

/**
 * Settings > Personal > Appearance: theme, density, time zone and reduce motion, saved
 * to the account so they follow you across devices. Sections contributed by
 * other plugins (tips) render after the own sections.
 */
export function AppearancePage() {
  const showTheme = useSettingsSectionShown("theme");
  const showDensity = useSettingsSectionShown("density");
  const showMotion = useSettingsSectionShown("motion");
  const showTimeZone = useSettingsSectionShown("time-zone");

  return (
    <SettingsPageLayout title="Appearance">
      <div className="space-y-6">
        {showTheme && <ThemeSection />}
        {showDensity && <DensitySection />}
        {showTimeZone && <TimeZoneSection />}
        {showMotion && <MotionSection />}
        <SettingsContributedSections pageId="appearance" />
      </div>
    </SettingsPageLayout>
  );
}

function ThemeSection() {
  const { theme, setTheme } = useTheme();
  const themeClient = usePluginClient(ThemeApi);
  const setThemeMutation = themeClient.setTheme.useMutation();
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const handleSelect = async (next: Theme) => {
    if (next === theme) return;
    const previous = theme;
    // Apply immediately; roll back if the server refuses.
    setTheme(next);
    setSaving(true);
    const saved = await withToast(
      toast,
      setThemeMutation.mutateAsync({ theme: next }),
      { fail: "Failed to save theme" },
    );
    if (!saved.ok) setTheme(previous);
    setSaving(false);
  };

  return (
    <SettingsSection
      id="theme"
      title="Theme"
      description="Light, dark, or auto to follow your system."
    >
      <div id="field-theme">
        <ThemeModeSelector
          value={theme}
          onChange={(next) => void handleSelect(next)}
          disabled={saving}
        />
      </div>
    </SettingsSection>
  );
}

function DensitySection() {
  const { density, setDensity } = useUiPreferences();
  return (
    <SettingsSection
      id="density"
      title="Density"
      description="Compact fits more rows on a screen."
    >
      <div
        id="field-density"
        role="radiogroup"
        aria-label="Density"
        className="inline-flex items-center gap-0.5 rounded-md border border-border bg-surface-inset p-0.5"
      >
        {DENSITIES.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={density === option.id}
            onClick={() => setDensity(option.id)}
            className={cn(
              "inline-flex items-center rounded-[0.25rem] px-2 py-1 text-xs font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              density === option.id
                ? "bg-card text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </SettingsSection>
  );
}

function MotionSection() {
  const { reduceMotion, setReduceMotion, prefersReducedMotion } =
    useUiPreferences();
  return (
    <SettingsSection
      id="motion"
      title="Motion"
      description={
        prefersReducedMotion
          ? "Your system already asks for reduced motion, so animations and blurs are off. This setting cannot turn them back on."
          : "Turn off animations and blurs. Useful on slower devices."
      }
    >
      <Label
        id="field-reduce-motion"
        className="font-normal leading-normal flex items-center justify-between gap-3 text-sm"
      >
        <span>Reduce motion</span>
        <Toggle
          checked={reduceMotion || prefersReducedMotion}
          disabled={prefersReducedMotion}
          onCheckedChange={(checked) => setReduceMotion(checked)}
          aria-label="Reduce motion"
        />
      </Label>
    </SettingsSection>
  );
}

function TimeZoneSection() {
  const { timeZone, setTimeZone } = useUiPreferences();
  const options = useMemo(
    () =>
      buildTimeZoneOptions({
        supported:
          typeof Intl.supportedValuesOf === "function"
            ? Intl.supportedValuesOf("timeZone")
            : [],
        localZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        current: timeZone,
      }),
    [timeZone],
  );
  return (
    <SettingsSection
      id="time-zone"
      title="Time zone"
      description="The zone used for chart axes, tooltips and timestamps. The zone is always shown next to charts."
    >
      <div id="field-time-zone" className="max-w-sm">
        <Select value={timeZone} onValueChange={setTimeZone}>
          <SelectTrigger aria-label="Time zone">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </SettingsSection>
  );
}
