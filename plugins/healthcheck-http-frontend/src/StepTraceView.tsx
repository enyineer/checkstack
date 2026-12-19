import React from "react";
import { Disclosure } from "@checkstack/ui";
import type { TraceStep } from "./trace.logic";

const Headers: React.FC<{ label: string; headers: Record<string, string> }> = ({ label, headers }) => {
  const entries = Object.entries(headers);
  if (entries.length === 0) return <p className="text-xs text-muted-foreground">No {label.toLowerCase()}.</p>;
  return (
    <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs" aria-label={label}>
      {entries.map(([name, value]) => (
        <React.Fragment key={name}>
          <dt className="truncate font-mono text-muted-foreground">{name}</dt>
          <dd className="break-all font-mono">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
};

const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-1 rounded-md border border-border bg-surface-inset p-2" aria-label={title}>
    <h4 className="text-xs font-semibold">{title}</h4>
    {children}
  </section>
);

/**
 * One step of the last test: what was sent, what came back, the values it
 * extracted and how long it took. Everything shown is already masked by the
 * server (credential headers, extracted secrets and secrets from the flow).
 */
export const StepTraceView: React.FC<{ trace: TraceStep }> = ({ trace }) => {
  const { request, response } = trace;
  return (
    <div className="space-y-2" data-testid="step-trace">
      {trace.failure && (
        <p className="rounded-md border border-status-down bg-card p-2 text-xs text-status-down-text" role="note">
          {trace.failure}
        </p>
      )}
      {trace.status === "skipped" && !trace.failure && (
        <p className="text-xs text-muted-foreground">Skipped: an earlier step stopped the flow.</p>
      )}
      {trace.delayMs ? (
        <p className="text-xs text-muted-foreground">Waited {trace.delayMs} ms before sending.</p>
      ) : null}
      {request && (
        <Block title="Request">
          <p className="break-all font-mono text-xs">
            <span className="font-semibold">{request.method}</span> {request.url}
          </p>
          <Headers label="Request headers" headers={request.headers} />
          {request.body !== undefined && request.body !== "" && (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-card p-2 font-mono text-xs">
              {request.body}
            </pre>
          )}
        </Block>
      )}
      {response && (
        <Block title="Response">
          <p className="text-xs">
            <span className="font-mono font-semibold">{response.statusCode}</span>{" "}
            {response.statusText}
            {trace.responseTimeMs === undefined ? "" : ` in ${trace.responseTimeMs} ms`}
            {response.bodyBytes ? `, ${response.bodyBytes} bytes` : ""}
          </p>
          {response.redirects && response.redirects.length > 0 && (
            <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
              {response.redirects.map((hop, index) => (
                <li key={index} className="break-all">
                  Redirect {hop.status} to <span className="font-mono">{hop.url}</span>
                </li>
              ))}
            </ol>
          )}
          <Disclosure label="Headers" summary={`(${Object.keys(response.headers).length})`}>
            <div className="mt-1">
              <Headers label="Response headers" headers={response.headers} />
            </div>
          </Disclosure>
          {response.body === "" ? (
            <p className="text-xs text-muted-foreground">Empty body.</p>
          ) : (
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-card p-2 font-mono text-xs">
              {response.body}
            </pre>
          )}
        </Block>
      )}
      {trace.extracted && Object.keys(trace.extracted).length > 0 && (
        <Block title="Extracted values">
          <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
            {Object.entries(trace.extracted).map(([name, value]) => (
              <React.Fragment key={name}>
                <dt className="truncate font-mono text-muted-foreground">{name}</dt>
                <dd className="break-all font-mono">{value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </Block>
      )}
    </div>
  );
};
