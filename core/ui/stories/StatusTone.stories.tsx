import type { Meta, StoryObj } from "@storybook/react";
import { StatusPill, pillToneKind, statusKindStyles, type StatusPillTone, cn } from "../src";

const meta: Meta = {
  title: "Foundations/StatusTone",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const TONES: StatusPillTone[] = ["ok", "warn", "down", "unknown", "info"];

/**
 * Each shared status tone as a pill (glyph + word) next to the Porcelain
 * status kind it maps onto (`pillToneKind`) and that kind's text token, so the
 * mapping is reviewable in both light and dark themes.
 */
export const AllTones: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {TONES.map((tone) => {
        const kind = pillToneKind[tone];
        return (
          <div key={tone} className="flex items-center gap-4">
            <StatusPill tone={tone}>{tone}</StatusPill>
            <span className={cn("text-sm", statusKindStyles[kind].text)}>
              {kind}
            </span>
          </div>
        );
      })}
    </div>
  ),
};

/**
 * How the incident/maintenance plugins map onto the tones. The severity ramp
 * is info(minor) -> warn(major) -> down(critical); incident status
 * "monitoring" and maintenance "scheduled" also read as informational.
 */
const MAPPING: Array<{ label: string; tone: StatusPillTone }> = [
  { label: "severity: minor", tone: "info" },
  { label: "severity: major", tone: "warn" },
  { label: "severity: critical", tone: "down" },
  { label: "status: monitoring / scheduled", tone: "info" },
  { label: "status: resolved / completed", tone: "ok" },
  { label: "status: cancelled", tone: "unknown" },
  { label: "announcement severity: info", tone: "info" },
  { label: "announcement severity: warning", tone: "warn" },
  { label: "announcement severity: critical", tone: "down" },
];

export const DomainMapping: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {MAPPING.map(({ label, tone }) => (
        <div key={label} className="flex items-center gap-3">
          <StatusPill tone={tone}>{tone}</StatusPill>
          <span className="text-sm text-muted-foreground">{label}</span>
        </div>
      ))}
    </div>
  ),
};
