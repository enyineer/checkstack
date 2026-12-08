import React from "react";
import {
  AnnouncementsWidgetDtoSchema,
  announcementSeverityToKind,
  type AnnouncementSeverity,
} from "@checkstack/announcement-common";
import {
  MarkdownBlock,
  StatusBadge,
  cn,
  statusKindStyles,
} from "@checkstack/ui";
import type { StatusWidgetRendererProps } from "@checkstack/status-page-common";
import { Info, AlertTriangle, AlertOctagon, Megaphone } from "lucide-react";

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

function SeverityIcon({
  severity,
  className,
}: {
  severity: AnnouncementSeverity;
  className?: string;
}) {
  switch (severity) {
    case "critical": {
      return <AlertOctagon className={className} />;
    }
    case "warning": {
      return <AlertTriangle className={className} />;
    }
    default: {
      return <Info className={className} />;
    }
  }
}

export const StatusAnnouncementsWidget: React.FC<StatusWidgetRendererProps> = ({
  data,
  label,
}) => {
  const parsed = AnnouncementsWidgetDtoSchema.safeParse(data);
  if (!parsed.success || parsed.data.announcements.length === 0) return null;
  return (
    <section className="overflow-hidden rounded-[var(--d-card-r)] border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-5 py-3">
        <Megaphone className="h-4 w-4 text-muted-foreground" />
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {label ?? "Announcements"}
        </h3>
      </div>
      <div className="space-y-3 p-5">
        {parsed.data.announcements.map((a, i) => {
          const kind = announcementSeverityToKind({ severity: a.severity });
          return (
            <article
              key={i}
              className="rounded-[var(--d-card-r)] border border-border bg-card p-[var(--d-pad)]"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityIcon
                    severity={a.severity}
                    className={cn(
                      "h-4 w-4 shrink-0",
                      statusKindStyles[kind].text,
                    )}
                  />
                  <h4 className="font-semibold">{a.title}</h4>
                  <StatusBadge
                    size="sm"
                    status={kind}
                    label={SEVERITY_LABELS[a.severity]}
                  />
                </div>
                <div className="mt-2 text-sm text-muted-foreground">
                  <MarkdownBlock size="sm">{a.message}</MarkdownBlock>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
