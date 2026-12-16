import type { ReactNode } from "react";

export interface Fact {
  label: string;
  value: ReactNode;
}

export interface FactListProps {
  facts: ReadonlyArray<Fact | null | undefined | false>;
}

/**
 * A compact label/value list (`<dl>`). Falsy entries are skipped, so optional
 * facts read `cond && { label, value }`. An inner list, not a card: it carries
 * no background and works on any surface.
 */
export function FactList({ facts }: FactListProps) {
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
