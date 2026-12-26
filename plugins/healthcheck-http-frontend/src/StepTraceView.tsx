import React from "react";
import { CodeBlock, Disclosure, EmptyHint, FactList, FormError, Panel, Subheading } from "@checkstack/ui";
import type { TraceStep } from "./trace.logic";

const Headers: React.FC<{ label: string; headers: Record<string, string> }> = ({ label, headers }) => {
  const entries = Object.entries(headers);
  if (entries.length === 0) return <EmptyHint className="text-xs">No {label.toLowerCase()}.</EmptyHint>;
  return <ValueList entries={entries} />;
};

const ValueList: React.FC<{ entries: ReadonlyArray<readonly [string, string]> }> = ({ entries }) => (
  <FactList
    size="sm"
    mono
    labelWidth="10rem"
    facts={entries.map(([name, value]) => ({ key: name, label: name, value }))}
  />
);

const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <Panel as="section" surface="inset" padding="sm" className="space-y-1" aria-label={title}>
    <Subheading headingLevel={4}>{title}</Subheading>
    {children}
  </Panel>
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
        <FormError className="text-xs" role="note">
          {trace.failure}
        </FormError>
      )}
      {trace.status === "skipped" && !trace.failure && (
        <p className="text-xs text-muted-foreground">Skipped: an earlier step stopped the flow.</p>
      )}
      {trace.delayMs ? (
        <p className="text-xs text-muted-foreground">Waited {trace.delayMs} ms before sending.</p>
      ) : null}
      {request && (
        <Block title="Request">
          <p className="[overflow-wrap:anywhere] font-mono text-xs">
            <span className="font-semibold">{request.method}</span> {request.url}
          </p>
          <Headers label="Request headers" headers={request.headers} />
          {request.body !== undefined && request.body !== "" && (
            <CodeBlock code={request.body} ariaLabel="Request body" maxHeight="sm" wrap />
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
                <li key={index} className="[overflow-wrap:anywhere]">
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
            <CodeBlock code={response.body} ariaLabel="Response body" maxHeight="md" wrap />
          )}
        </Block>
      )}
      {trace.extracted && Object.keys(trace.extracted).length > 0 && (
        <Block title="Extracted values">
          <ValueList entries={Object.entries(trace.extracted)} />
        </Block>
      )}
    </div>
  );
};
