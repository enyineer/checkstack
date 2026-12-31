import React from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import {
  Badge,
  Panel,
} from "@checkstack/ui";
import type {
  DownloadPlan,
  ProbeResult,
} from "@checkstack/outbound-proxy-common";
import { certificateCountLabel } from "../outbound-network.logic";

/** The plan of a download in words: proxy, certificates, fallback. */
export function PlanSummary({
  plan,
}: {
  plan: DownloadPlan;
}): React.ReactElement {
  const proxy = plan.proxy.used
    ? `Through the proxy ${plan.proxy.host ?? ""} (${
        plan.proxy.source === "settings"
          ? "from these settings"
          : "set on the server"
      }).`
    : "Directly, without a proxy.";
  return (
    <ul className="space-y-1 text-sm text-muted-foreground">
      <li>{proxy}</li>
      <li>
        {plan.trustedCertificateCount === 0
          ? "Only the usual public certificates are trusted."
          : `The usual public certificates and ${certificateCountLabel({
              count: plan.trustedCertificateCount,
            })} of yours are trusted.`}
      </li>
      <li>
        {plan.candidates.some((c) => !c.direct)
          ? plan.allowDirectFallback
            ? "If the mirror fails, the original address is used."
            : "Only the mirror is used, never the original address."
          : "No mirror rule covers this address."}
      </li>
    </ul>
  );
}

/**
 * The URLs a download would try, in order, with what a probe of each one found.
 * Long URLs wrap (they never push the page sideways on a phone).
 */
export function ProbeList({
  plan,
  probes,
}: {
  plan: DownloadPlan;
  probes: readonly ProbeResult[] | undefined;
}): React.ReactElement {
  return (
    <ol className="space-y-2">
      {plan.candidates.map((candidate, index) => {
        const probe = probes?.find(
          (p) => p.url === candidate.url && p.direct === candidate.direct,
        );
        return (
          <Panel as="li" key={`${candidate.url}-${candidate.direct}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Try {index + 1}
              </span>
              <Badge variant={candidate.direct ? "outline" : "secondary"}>
                {candidate.direct
                  ? "Original address"
                  : `Mirror${candidate.mirrorRuleName ? `: ${candidate.mirrorRuleName}` : ""}`}
              </Badge>
              {candidate.sendsCredentials && (
                <Badge variant="outline">Signs in</Badge>
              )}
              {probe && (
                <span
                  className="ml-auto inline-flex items-center gap-1 text-sm"
                  data-testid="probe-verdict"
                >
                  {probe.ok ? (
                    <>
                      <CheckCircle2
                        className="h-4 w-4 text-status-up-text"
                        aria-hidden
                      />
                      Reachable ({probe.status}, {probe.durationMs} ms)
                    </>
                  ) : (
                    <>
                      <XCircle
                        className="h-4 w-4 text-status-down-text"
                        aria-hidden
                      />
                      Failed
                    </>
                  )}
                </span>
              )}
            </div>
            <p className="mt-1 [overflow-wrap:anywhere] font-mono text-xs">{candidate.url}</p>
            {probe && !probe.ok && (
              <div className="mt-2 flex items-start gap-2 text-sm">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-degraded-text"
                  aria-hidden
                />
                <div className="min-w-0">
                  <p className="break-words">{probe.message}</p>
                  {probe.hint && (
                    <p className="mt-1 text-muted-foreground">{probe.hint}</p>
                  )}
                </div>
              </div>
            )}
          </Panel>
        );
      })}
    </ol>
  );
}
