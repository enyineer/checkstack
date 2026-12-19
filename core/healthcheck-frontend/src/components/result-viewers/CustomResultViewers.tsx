import React from "react";
import type { ResultViewerSlotContext } from "@checkstack/healthcheck-common";
import { Badge, cn, TableScroller, usePerformance } from "@checkstack/ui";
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
      "bg-status-down/10 text-status-down-text ring-1 ring-status-down",
  );
  if (context.mode !== "pick" || !context.onPick) {
    return <span className={className}>{children}</span>;
  }
  const onPick = context.onPick;
  return (
    <button
      type="button"
      className={cn(
        className,
        "underline decoration-dotted hover:bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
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
    </button>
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
        <h3 className="text-sm font-medium">{context.label}</h3>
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
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
              {entry.subject !== undefined && (
                <>
                  <dt className="text-muted-foreground">Subject</dt>
                  <dd className="break-all">
                    {index === 0 ? (
                      <Pickable
                        context={context}
                        field="subject"
                        value={entry.subject}
                        label="Subject"
                      >
                        {entry.subject}
                      </Pickable>
                    ) : (
                      entry.subject
                    )}
                  </dd>
                </>
              )}
              {entry.issuer !== undefined && (
                <>
                  <dt className="text-muted-foreground">Issuer</dt>
                  <dd className="break-all">
                    {index === 0 ? (
                      <Pickable
                        context={context}
                        field="issuer"
                        value={entry.issuer}
                        label="Issuer"
                      >
                        {entry.issuer}
                      </Pickable>
                    ) : (
                      entry.issuer
                    )}
                  </dd>
                </>
              )}
              {(entry.validFrom !== undefined ||
                entry.validTo !== undefined) && (
                <>
                  <dt className="text-muted-foreground">Valid</dt>
                  <dd className="tabular-nums">
                    {entry.validFrom ?? "?"} to {entry.validTo ?? "?"}
                  </dd>
                </>
              )}
              {entry.fingerprint !== undefined && (
                <>
                  <dt className="text-muted-foreground">Fingerprint</dt>
                  <dd className="break-all font-mono">{entry.fingerprint}</dd>
                </>
              )}
              {entry.altNames !== undefined && (
                <>
                  <dt className="text-muted-foreground">Names</dt>
                  <dd className="break-all">{entry.altNames}</dd>
                </>
              )}
            </dl>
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
        <h3 className="text-sm font-medium">{context.label}</h3>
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
        <TableScroller label="DNS records">
          <table className="w-full text-sm">
            <thead className="sr-only">
              <tr>
                <th>Type</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {model.values.map((value, index) => (
                <tr
                  key={`${index}-${value}`}
                  className="border-t border-border/50 first:border-t-0"
                >
                  <td className="w-16 py-1 pr-2 text-xs text-muted-foreground">
                    {model.recordType ?? ""}
                  </td>
                  <td className="break-all py-1">
                    <Pickable
                      context={context}
                      field="values"
                      value={value}
                      label="Records"
                    >
                      {value}
                    </Pickable>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroller>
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
        <h3 className="text-sm font-medium">{context.label}</h3>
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
          <table className="w-full border-collapse text-xs">
            {/* shell-sticky-ok: pins to the table's own overflow-auto scrollport */}
            <thead className="sticky top-0 bg-surface-inset">
              <tr>
                {model.columns.map((column) => (
                  <th
                    key={column}
                    scope="col"
                    className="px-3 py-1.5 text-left font-medium"
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t border-border/50">
                  {model.columns.map((column) => (
                    <td
                      key={column}
                      className={cn(
                        "max-w-[24rem] truncate px-3 py-1 font-mono",
                        row[column] === null && "text-muted-foreground italic",
                      )}
                      title={sqlCellText(row[column])}
                    >
                      {sqlCellText(row[column])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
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
