import React from "react";
import type { ResultViewerSlotContext } from "@checkstack/healthcheck-common";
import {
  Badge,
  Button,
  cn,
  FactList,
  Subheading,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  usePerformance,
} from "@checkstack/ui";
import { Lock, ShieldExclamationPoint, ShieldCheck } from "lucide-react";
import {
  buildDnsRecordsModel,
  buildSqlGridModel,
  buildTlsChainModel,
  sqlCellText,
  type ExpiryTone,
} from "./result-viewers.logic";

/**
 * Built-in custom result viewers, registered as `ResultViewerSlot` fillers.
 * Each parses its collector's stored result and returns `null` when the shape
 * does not fit: the host then falls back to the generic ResultViewer view.
 * Every container carries its own opaque surface.
 */

const surface = "rounded-md border border-border bg-card";

const toneClass: Record<ExpiryTone, string> = {
  ok: "text-status-up-text",
  warning: "text-status-degraded-text",
  expired: "text-status-down-text",
  unknown: "text-muted-foreground",
};

/** A value that turns into an "add rule" button in pick mode. */
const Pickable: React.FC<{
  context: ResultViewerSlotContext;
  field: string;
  value: unknown;
  label?: string;
  children: React.ReactNode;
}> = ({ context, field, value, label, children }) => {
  const path = `$.${field}`;
  const failing = context.failingPaths.includes(path);
  const className = cn(
    "rounded-sm px-1 font-mono",
    failing &&
      "bg-surface-inset text-status-down-text ring-1 ring-status-down",
  );
  if (context.mode !== "pick" || !context.onPick) {
    return <span className={className}>{children}</span>;
  }
  const onPick = context.onPick;
  return (
    <Button
      variant="ghost"
      size="inline"
      className={cn(className, "font-mono underline decoration-dotted")}
      onClick={() =>
        onPick({
          sectionId: context.entryId,
          path,
          value,
          ...(label ? { label } : {}),
        })
      }
      aria-label={`Add a rule on ${label ?? field}`}
    >
      {children}
    </Button>
  );
};

export const TlsCertificateChainViewer: React.FC<ResultViewerSlotContext> = (
  context,
) => {
  const model = buildTlsChainModel(context.value);
  if (!model) return null;
  return (
    <section
      className={cn(surface, "p-3")}
      aria-label={`${context.label}: certificate chain`}
    >
      <header className="mb-3 flex flex-wrap items-center gap-2">
        {model.valid === false ? (
          <ShieldExclamationPoint className="h-4 w-4 text-status-down-text" aria-hidden />
        ) : (
          <ShieldCheck className="h-4 w-4 text-status-up-text" aria-hidden />
        )}
        <Subheading>{context.label}</Subheading>
        {model.daysRemaining !== undefined && (
          <span className={cn("text-sm tabular-nums", toneClass[model.tone])}>
            <Pickable
              context={context}
              field="daysRemaining"
              value={model.daysRemaining}
              label="Days remaining"
            >
              {model.daysRemaining}
            </Pickable>{" "}
            {model.tone === "expired" ? "days (expired)" : "days remaining"}
          </span>
        )}
        {model.valid !== undefined && (
          <Pickable
            context={context}
            field="valid"
            value={model.valid}
            label="Valid"
          >
            {model.valid ? "valid" : "invalid"}
          </Pickable>
        )}
        {model.isSelfSigned && <Badge variant="outline">Self-signed</Badge>}
      </header>
      <ol className="space-y-2">
        {model.entries.map((entry, index) => (
          <li
            key={`${entry.role}-${entry.fingerprint ?? entry.subject ?? index}`}
            className="rounded-sm border border-border/60 bg-surface-inset p-2"
            style={{ marginLeft: `${index * 12}px` }}
          >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden />
              {entry.role}
            </div>
            <FactList
              className="mt-1"
              size="sm"
              facts={[
                entry.subject !== undefined && {
                  label: "Subject",
                  value: (
                    <span className="[overflow-wrap:anywhere]">
                      {index === 0 ? (
                        <Pickable context={context} field="subject" value={entry.subject} label="Subject">
                          {entry.subject}
                        </Pickable>
                      ) : (
                        entry.subject
                      )}
                    </span>
                  ),
                },
                entry.issuer !== undefined && {
                  label: "Issuer",
                  value: (
                    <span className="[overflow-wrap:anywhere]">
                      {index === 0 ? (
                        <Pickable context={context} field="issuer" value={entry.issuer} label="Issuer">
                          {entry.issuer}
                        </Pickable>
                      ) : (
                        entry.issuer
                      )}
                    </span>
                  ),
                },
                (entry.validFrom !== undefined || entry.validTo !== undefined) && {
                  label: "Valid",
                  value: (
                    <span className="tabular-nums">
                      {entry.validFrom ?? "?"} to {entry.validTo ?? "?"}
                    </span>
                  ),
                },
                entry.fingerprint !== undefined && {
                  label: "Fingerprint",
                  value: <span className="[overflow-wrap:anywhere] font-mono">{entry.fingerprint}</span>,
                },
                entry.altNames !== undefined && {
                  label: "Names",
                  value: <span className="[overflow-wrap:anywhere]">{entry.altNames}</span>,
                },
              ]}
            />
          </li>
        ))}
      </ol>
    </section>
  );
};

export const DnsRecordsViewer: React.FC<ResultViewerSlotContext> = (
  context,
) => {
  const model = buildDnsRecordsModel(context.value);
  if (!model) return null;
  return (
    <section
      className={cn(surface, "p-3")}
      aria-label={`${context.label}: DNS records`}
    >
      <header className="mb-2 flex flex-wrap items-baseline gap-2">
        <Subheading>{context.label}</Subheading>
        <span className="text-xs text-muted-foreground tabular-nums">
          <Pickable
            context={context}
            field="recordCount"
            value={model.recordCount}
            label="Record count"
          >
            {model.recordCount}
          </Pickable>{" "}
          {model.recordType ?? ""}{" "}
          {model.recordCount === 1 ? "record" : "records"}
          {model.resolutionTimeMs !== undefined &&
            ` in ${model.resolutionTimeMs} ms`}
        </span>
      </header>
      {model.values.length === 0 ? (
        <p className="text-sm text-muted-foreground">No records returned.</p>
      ) : (
        <Table density="compact" scrollAriaLabel="DNS records">
          <TableHeader className="sr-only">
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {model.values.map((value, index) => (
              <TableRow key={`${index}-${value}`}>
                <TableCell className="w-16 text-xs text-muted-foreground">
                  {model.recordType ?? ""}
                </TableCell>
                <TableCell className="[overflow-wrap:anywhere]">
                  <Pickable context={context} field="values" value={value} label="Records">
                    {value}
                  </Pickable>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
};

export const SqlResultGridViewer: React.FC<ResultViewerSlotContext> = (
  context,
) => {
  const { isLowPower } = usePerformance();
  const model = buildSqlGridModel({
    value: context.value,
    maxRows: isLowPower ? 50 : 200,
  });
  if (!model) return null;
  return (
    <section
      className={cn(surface, "overflow-hidden")}
      aria-label={`${context.label}: query result`}
    >
      <header className="flex flex-wrap items-baseline gap-2 border-b border-border px-3 py-2">
        <Subheading>{context.label}</Subheading>
        <span className="text-xs text-muted-foreground tabular-nums">
          <Pickable
            context={context}
            field="rowCount"
            value={model.rowCount}
            label="Row count"
          >
            {model.rowCount}
          </Pickable>{" "}
          {model.rowCount === 1 ? "row" : "rows"}
          {model.executionTimeMs !== undefined &&
            ` in ${model.executionTimeMs} ms`}
        </span>
      </header>
      {model.columns.length === 0 ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">
          The query returned no rows.
        </p>
      ) : (
        <div className="max-h-96 overflow-auto bg-card">
          <Table density="compact" bare className="border-collapse text-xs">
            {/* shell-sticky-ok: pins to the table's own overflow-auto scrollport */}
            <TableHeader className="sticky top-0 bg-surface-inset">
              <TableRow>
                {model.columns.map((column) => (
                  <TableHead key={column} scope="col" className="font-medium">
                    {column}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {model.rows.map((row, rowIndex) => (
                <TableRow key={rowIndex}>
                  {model.columns.map((column) => (
                    <TableCell
                      key={column}
                      className={cn(
                        "max-w-[24rem] truncate font-mono",
                        row[column] === null && "text-muted-foreground italic",
                      )}
                      title={sqlCellText(row[column])}
                    >
                      {sqlCellText(row[column])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {model.hiddenRows > 0 && (
            <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
              {model.hiddenRows} more {model.hiddenRows === 1 ? "row" : "rows"}{" "}
              not shown.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
