import React from "react";
import {
  announcementSeverityToKind,
  type AnnouncementsWidgetDto,
  type AnnouncementSeverity,
} from "@checkstack/announcement-common";
import {
  MarkdownBlock,
  Panel,
  SectionCard,
  StatusBadge,
  Subheading,
} from "@checkstack/ui";
import type { StatusWidgetRendererProps } from "@checkstack/status-page-common";

/**
 * PURE, prop-only status-page renderer for the announcement widget. Like every
 * status-page widget renderer it receives the already-resolved, field-allow-
 * listed DTO as `data` and makes no data call of its own - that is what keeps a
 * public widget unable to leak internal data.
 */

const SEVERITY_LABELS: Record<AnnouncementSeverity, string> = {
  critical: "Critical",
  warning: "Warning",
  info: "Info",
};

export const StatusAnnouncementsWidget: React.FC<
  StatusWidgetRendererProps<AnnouncementsWidgetDto>
> = ({ data, label }) => {
  if (data.announcements.length === 0) return null;
  return (
    <SectionCard title={label ?? "Announcements"} headingLevel={2}>
      <div className="space-y-3 p-4 sm:p-5">
        {data.announcements.map((a, i) => (
          <Panel as="article" key={i} padding="none" className="p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <Subheading headingLevel={3} className="max-w-full text-base">
                <span className="min-w-0 [overflow-wrap:anywhere]">{a.title}</span>
              </Subheading>
              <StatusBadge
                size="sm"
                status={announcementSeverityToKind({ severity: a.severity })}
                label={SEVERITY_LABELS[a.severity]}
              />
            </div>
            <div className="mt-2 text-sm text-muted-foreground">
              <MarkdownBlock size="sm">{a.message}</MarkdownBlock>
            </div>
          </Panel>
        ))}
      </div>
    </SectionCard>
  );
};
