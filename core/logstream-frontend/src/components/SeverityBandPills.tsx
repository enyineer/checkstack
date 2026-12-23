import { Chip, cn, type Tone } from "@checkstack/ui";
import { SEVERITY_BANDS, type SeverityBand } from "@checkstack/logstream-common";
import {
  severityBandIcon,
  severityBandLabel,
  severityBandToTone,
  type SeverityBandTone,
} from "../lib/severity-tone";

const CHIP_TONE: Record<SeverityBandTone, Tone> = {
  error: "danger",
  warn: "warning",
  info: "info",
  neutral: "neutral",
};

export interface SeverityBandPillsProps {
  /** Currently selected bands; empty = no severity filter (all bands). */
  value: SeverityBand[];
  /** Called with the clicked band; the parent applies its toggle semantics. */
  onToggle: (band: SeverityBand) => void;
  className?: string;
}

/**
 * The severity-band filter pill row (one toggleable chip per band), shared by
 * the explorer's toolbar and the overview's "Top patterns" card so the two
 * filters look and behave identically.
 */
export function SeverityBandPills({
  value,
  onToggle,
  className,
}: SeverityBandPillsProps) {
  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      {SEVERITY_BANDS.map((band) => {
        const Icon = severityBandIcon(band);
        return (
          <Chip
            key={band}
            selected={value.includes(band)}
            tone={CHIP_TONE[severityBandToTone(band)]}
            onClick={() => onToggle(band)}
            icon={<Icon aria-hidden />}
          >
            {severityBandLabel(band)}
          </Chip>
        );
      })}
    </div>
  );
}
