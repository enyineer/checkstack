import React from "react";
import {
  ExtensionComponent,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import {
  ProblemEvidenceSlot,
  type ProblemDetail,
  type ProblemEvidenceMoment,
} from "@checkstack/problems-common";
import { CopyableValue, Disclosure, IdText } from "@checkstack/ui";
import { humanizeKey } from "../../logic/problem-story.logic";
import { flattenEvidence } from "../../logic/problem-display.logic";

/** The labelled fallback for a kind with no renderer: field names read as labels, never raw paths. */
export const EvidenceTable: React.FC<{ evidence: Record<string, unknown> }> = ({ evidence }) => {
  const rows = flattenEvidence({ evidence });
  return (
    <dl className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {rows.map((row) => (
        <React.Fragment key={row.key}>
          <dt className="text-muted-foreground">
            {row.key
              .split(".")
              .map((part) => humanizeKey({ key: part }))
              .join(" / ")}
          </dt>
          <dd className="[overflow-wrap:anywhere]">{row.value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
};

/** One moment's evidence: the kind's own renderer when it ships one, else the labelled table. */
export const EvidencePanel: React.FC<{
  title: string;
  kindId: string;
  evidence: Record<string, unknown> | null;
  moment: ProblemEvidenceMoment;
}> = ({ title, kindId, evidence, moment }) => {
  const renderers = useSlotExtensions(ProblemEvidenceSlot).filter(
    (extension) => extension.metadata.kindId === kindId,
  );
  return (
    <section className="rounded border border-border bg-surface p-3" data-testid={`evidence-${moment}`}>
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h3>
      {evidence === null ? (
        <p className="text-sm text-muted-foreground">Nothing recorded.</p>
      ) : renderers.length > 0 ? (
        renderers.map((extension) => (
          <ExtensionComponent
            key={extension.id}
            extension={extension}
            context={{ kindId, evidence, moment }}
          />
        ))
      ) : (
        <EvidenceTable evidence={evidence} />
      )}
    </section>
  );
};

/**
 * Everything a power user may want, folded away: the identifiers, the recovery
 * rule, the evidence as the kind recorded it (its own renderer when the kind
 * shows its findings through a story) and the raw JSON.
 */
export const TechnicalDetails: React.FC<{
  problem: ProblemDetail;
  recoveryLine: string;
  openTitle: string;
  /** Show the kind's own evidence renderers here (the kind ships a story, so they left the Findings position). */
  withRenderers: boolean;
}> = ({ problem, recoveryLine, openTitle, withRenderers }) => {
  const closed = problem.state === "closed";
  const later = closed ? problem.evidenceAtClose : problem.evidenceLatest;
  return (
    <section className="rounded-lg border border-border bg-card p-3" data-testid="problem-technical">
      <Disclosure label="Technical details" summary="ids, evidence, recovery rule">
        <div className="mt-3 space-y-4">
          <dl className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Problem</dt>
            <dd>
              <CopyableValue value={problem.id} label="Problem id" />
            </dd>
            <dt className="text-muted-foreground">Kind</dt>
            <dd className="[overflow-wrap:anywhere]">
              {problem.kindLabel}{" "}
              {/* id-display: technical details, the stable kind key quoted in bug reports */}
              <IdText value={problem.kindId} />
            </dd>
            <dt className="text-muted-foreground">Recovery rule</dt>
            <dd>{recoveryLine}</dd>
          </dl>
          {withRenderers && (
            <div className="grid gap-3 md:grid-cols-2">
              <EvidencePanel
                title={openTitle}
                kindId={problem.kindId}
                evidence={problem.evidenceAtOpen}
                moment="open"
              />
              <EvidencePanel
                title={closed ? "When it closed" : "Now"}
                kindId={problem.kindId}
                evidence={later}
                moment={closed ? "close" : "latest"}
              />
            </div>
          )}
          <Disclosure label="Raw evidence (JSON)">
            <pre
              className="mt-2 max-h-80 overflow-auto rounded bg-inset p-3 text-xs"
              data-testid="problem-raw-json"
              data-id-display
            >
              {JSON.stringify(
                { key: problem.key, atOpen: problem.evidenceAtOpen, latest: later },
                null,
                2,
              )}
            </pre>
          </Disclosure>
        </div>
      </Disclosure>
    </section>
  );
};
