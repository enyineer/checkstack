import React from "react";
import type { StatusOrNeutral } from "@checkstack/common";
import { KpiValue, SettingsSection } from "@checkstack/ui";

/**
 * A number-led summary section (Porcelain): a `SettingsSection` with the
 * title and a right-aligned cluster (status badge + action) in its header,
 * then a single hero figure as a `KpiValue`, a caption, and optional metadata
 * / footer rows. The hero carries a status glyph when `status` is a real
 * status (never colour alone); a neutral status leaves it in ink.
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
  /** The single most important figure, rendered as the hero. */
  hero: string;
  /** Small caption beneath the hero, e.g. "installed size". */
  caption: string;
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
  hero,
  caption,
  trailing,
  meta,
  children,
}) => (
  <SettingsSection
    id={id}
    title={title}
    actions={trailing}
  >
    <div>
      <KpiValue
        value={hero}
        size="card"
        status={status === "neutral" ? undefined : status}
      />
      <p className="mt-1 text-xs text-muted-foreground">{caption}</p>
    </div>

    {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}

    {children && <div className="mt-3">{children}</div>}
  </SettingsSection>
);
