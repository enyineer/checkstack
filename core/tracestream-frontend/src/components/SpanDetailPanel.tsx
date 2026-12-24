import type { ReactNode } from "react";
import {
  Alert,
  FactList,
  IdText,
  Panel,
  StatusBadge,
  Subheading,
  DateTimeText,
  formatSpanDuration,
  NoValue,
  NO_VALUE,
} from "@checkstack/ui";
import { spanStatusToKind } from "@checkstack/telemetry-common";
import { spanKindLabel, spanStatusLabel } from "../lib/span-kind";
import type { TraceSpan } from "@checkstack/tracestream-common";

export interface SpanDetailPanelProps {
  span: TraceSpan;
}

/**
 * Detail for one selected span: identity, timing and status, then its
 * attributes, the attributes of its service and its events. Rendered inside the trace view's
 * detail pane (desktop) or a Sheet (mobile).
 */
export function SpanDetailPanel({ span }: SpanDetailPanelProps) {
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Subheading headingLevel={3} className="min-w-0 truncate">
            {span.name}
          </Subheading>
          <StatusBadge
            status={spanStatusToKind({ status: span.statusCode })}
            label={spanStatusLabel(span.statusCode)}
          />
        </div>
        {span.serviceName && (
          <p className="text-sm text-muted-foreground">{span.serviceName}</p>
        )}
      </div>

      <FactList
        layout="stacked"
        columns={2}
        className="grid-cols-1 min-[400px]:grid-cols-2"
        facts={[
          { label: "Duration", value: <FieldValue>{formatSpanDuration(span.durationMs)}</FieldValue> },
          { label: "Kind", value: <FieldValue>{spanKindLabel(span.kind)}</FieldValue> },
          { label: "Start", value: <FieldValue><DateTimeText value={span.startTs} mode="datetime-ms" /></FieldValue> },
          { label: "End", value: <FieldValue><DateTimeText value={span.endTs} mode="datetime-ms" /></FieldValue> },
          { label: "Step ID", value: <FieldValue><IdText value={span.spanId} /></FieldValue> },
          { label: "Parent step", value: <FieldValue>{span.parentSpanId ? <IdText value={span.parentSpanId} /> : <NoValue />}</FieldValue> },
        ]}
      />

      {span.statusMessage && (
        <Alert tone="danger" className="text-sm">
          {span.statusMessage}
        </Alert>
      )}

      <AttributeTable title="Attributes" attributes={span.attributes} />
      <AttributeTable
        title="Attributes of the service"
        attributes={span.resourceAttributes}
      />

      {span.events && span.events.length > 0 && (
        <section className="space-y-2">
          <Subheading headingLevel={4} variant="label">
            Events
          </Subheading>
          <ul className="space-y-2">
            {span.events.map((event, i) => (
              <Panel
                as="li"
                padding="sm"
                key={`${event.name}-${i}`}
                className="text-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {event.name}
                  </span>
                  <DateTimeText
                    value={event.ts}
                    mode="datetime-ms"
                    className="text-xs text-muted-foreground"
                  />
                </div>
                {event.attributes && (
                  <AttributeTable attributes={event.attributes} dense />
                )}
              </Panel>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function FieldValue({ children }: { children: ReactNode }) {
  return <span className="block break-words text-foreground">{children}</span>;
}

function AttributeTable({
  title,
  attributes,
  dense,
}: {
  title?: string;
  attributes: Record<string, unknown> | null | undefined;
  dense?: boolean;
}) {
  const entries = Object.entries(attributes ?? {});
  if (entries.length === 0) {
    if (!title) return null;
    return (
      <section className="space-y-1">
        <Subheading headingLevel={4} variant="label">
          {title}
        </Subheading>
        <p className="text-sm"><NoValue /></p>
      </section>
    );
  }
  return (
    <section className="space-y-1">
      {title && (
        <Subheading headingLevel={4} variant="label">
          {title}
        </Subheading>
      )}
      <FactList
        size="sm"
        mono
        labelWidth="33%"
        className={dense ? "mt-1" : undefined}
        facts={entries.map(([key, value]) => ({
          key,
          label: <span className="block truncate">{key}</span>,
          value: <span className="text-foreground">{renderValue(value)}</span>,
        }))}
      />
    </section>
  );
}

function renderValue(value: unknown): string {
  if (value === null || value === undefined) return NO_VALUE;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}
