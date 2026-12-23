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
import {
  CopyableValue,
  Disclosure,
  IdText,
  FactList,
  Panel,
  Subheading,
  CodeBlock,
} from "@checkstack/ui";
import { humanizeKey } from "../../logic/problem-story.logic";
import { flattenEvidence } from "../../logic/problem-display.logic";

/** The labelled fallback for a kind with no renderer: field names read as labels, never raw paths. */
export const EvidenceTable: React.FC<{ evidence: Record<string, unknown> }> = ({ evidence }) => {
  const rows = flattenEvidence({ evidence });
  return (
    <FactList
      facts={rows.map((row) => ({
        key: row.key,
        label: row.key
          .split(".")
          .map((part) => humanizeKey({ key: part }))
          .join(" / "),
        value: <span className="[overflow-wrap:anywhere]">{row.value}</span>,
      }))}
    />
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
    <Panel as="section" className="bg-surface" data-testid={`evidence-${moment}`}>
      <Subheading variant="label" className="mb-2">{title}</Subheading>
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
    </Panel>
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
    <Panel as="section" data-testid="problem-technical">
      <Disclosure label="Technical details" summary="ids, evidence, recovery rule">
        <div className="mt-3 space-y-4">
          <FactList
            facts={[
              { label: "Problem", value: <CopyableValue value={problem.id} noun="Problem id" /> },
              {
                label: "Kind",
                value: (
                  <span className="[overflow-wrap:anywhere]">
                    {problem.kindLabel}{" "}
                    {/* id-display: technical details, the stable kind key quoted in bug reports */}
                    <IdText value={problem.kindId} />
                  </span>
                ),
              },
              { label: "Recovery rule", value: recoveryLine },
            ]}
          />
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
            <div className="mt-2" data-testid="problem-raw-json" data-id-display>
              <CodeBlock
                ariaLabel="Raw evidence"
                maxHeight="lg"
                code={JSON.stringify(
                  { key: problem.key, atOpen: problem.evidenceAtOpen, latest: later },
                  null,
                  2,
                )}
              />
            </div>
          </Disclosure>
        </div>
      </Disclosure>
    </Panel>
  );
};
