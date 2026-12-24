import React from "react";
import type { StatusOrNeutral } from "@checkstack/common";
import { SettingsSection, StatTile, type Tone } from "@checkstack/ui";

/** The tone a status gives its figure: a real status colors it, neutral stays in ink. */
const TONE: Record<StatusOrNeutral, Tone> = {
  up: "success",
  degraded: "warning",
  down: "danger",
  maintenance: "info",
  nodata: "muted",
  paused: "muted",
  neutral: "neutral",
};

/**
 * A number-led summary section: a `SettingsSection` with the title and a
 * right-aligned cluster (status badge + action) in its header, then a single
 * hero figure as a `StatTile`, and optional metadata / footer rows. The figure
 * carries a status glyph when `status` is a real status (never color alone).
 *
 * Visual only - it owns no domain logic; callers pass already-formatted text.
 */
export interface SummaryPanelProps {
  /** Anchor id for the section (`section-<id>`). */
  id: string;
  /** Status of the hero figure; `neutral` (default) renders it in ink. */
  status?: StatusOrNeutral;
  /** Section title, e.g. "Install state". */
  title: string;
  /** What the hero figure counts, e.g. "Installed size". */
  label: string;
  /** The single most important figure, rendered as the hero. */
  hero: string;
  /** One muted line under the figure, e.g. "Not checked yet". */
  note?: string;
  /** Top-right cluster: status badge, action button, etc. */
  trailing?: React.ReactNode;
  /** Secondary metadata row (e.g. per-severity badges, last-run badge). */
  meta?: React.ReactNode;
  /** Footer content (explanatory copy, threshold notes, lists). */
  children?: React.ReactNode;
}

export const SummaryPanel: React.FC<SummaryPanelProps> = ({
  id,
  status = "neutral",
  title,
  label,
  hero,
  note,
  trailing,
  meta,
  children,
}) => (
  <SettingsSection
    id={id}
    title={title}
    actions={trailing}
  >
    <StatTile
      variant="plain"
      label={label}
      value={hero}
      note={note}
      tone={TONE[status]}
    />

    {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}

    {children && <div className="mt-3">{children}</div>}
  </SettingsSection>
);
