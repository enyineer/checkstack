import type { ReactNode } from "react";

export interface EvidenceFact {
  label: string;
  value: ReactNode;
}

export interface EvidenceFactsProps {
  facts: ReadonlyArray<EvidenceFact | null | undefined | false>;
}

/**
 * The building block of a kind's evidence renderer
 * (`defineProblemEvidenceRenderer`): a compact label/value list in the problem
 * page's "What happened" panels. Falsy entries are skipped, so optional
 * evidence reads `cond && { label, value }`.
 */
export function EvidenceFacts({ facts }: EvidenceFactsProps) {
  const shown = facts.flatMap((fact) => (fact ? [fact] : []));
  return (
    <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {shown.map((fact) => (
        <div key={fact.label} className="contents">
          <dt className="text-muted-foreground">{fact.label}</dt>
          <dd className="min-w-0 break-words">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
