import React from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@checkstack/ui";
import type {
  DownloadPlan,
  ProbeResult,
} from "@checkstack/outbound-proxy-common";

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
          : "from the HTTPS_PROXY environment"
      }).`
    : "Directly (no proxy applies to this URL).";
  return (
    <ul className="space-y-1 text-sm text-muted-foreground">
      <li>{proxy}</li>
      <li>
        {plan.trustedCertificateCount === 0
          ? "System certificate authorities only."
          : `System certificate authorities plus ${plan.trustedCertificateCount} trusted certificate${
              plan.trustedCertificateCount === 1 ? "" : "s"
            }.`}
      </li>
      <li>
        {plan.candidates.some((c) => !c.direct)
          ? plan.allowDirectFallback
            ? "A mirror matches; the original URL is the fallback."
            : "A mirror matches; the original URL is never contacted."
          : "No mirror rule matches this URL."}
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
          <li
            key={`${candidate.url}-${candidate.direct}`}
            className="rounded-md border border-border bg-card p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Try {index + 1}
              </span>
              <Badge variant={candidate.direct ? "outline" : "secondary"}>
                {candidate.direct
                  ? "Original URL"
                  : `Mirror${candidate.mirrorRuleName ? `: ${candidate.mirrorRuleName}` : ""}`}
              </Badge>
              {candidate.sendsCredentials && (
                <Badge variant="outline">Sends credentials</Badge>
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
            <p className="mt-1 break-all font-mono text-xs">{candidate.url}</p>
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
          </li>
        );
      })}
    </ol>
  );
}
