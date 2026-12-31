import React from "react";
import { cn, Disclosure } from "@checkstack/ui";
import { impactLegendSwatch } from "./canvas/dependencyEdge.logic";

function Entry({
  swatch,
  children,
}: {
  swatch: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2">
      <span className={cn("shrink-0", swatch)} aria-hidden />
      {children}
    </li>
  );
}

const LINE = "h-0.5 w-6";
const DOT = "size-3 rounded-sm border-2 border-background";

/** What the lines and dots of the map mean. Sits under the canvas, so it never covers a system. */
export const DependencyMapLegend: React.FC = () => (
  <Disclosure label="Legend">
    <div className="grid gap-x-8 gap-y-3 pt-1 text-xs text-muted-foreground sm:grid-cols-[auto_auto_minmax(0,1fr)]">
      <ul className="space-y-1.5" aria-label="Lines">
        <Entry swatch={cn(LINE, impactLegendSwatch.critical)}>
          On failure: stops working
        </Entry>
        <Entry swatch={cn(LINE, impactLegendSwatch.degraded)}>
          On failure: works worse
        </Entry>
        <Entry swatch={cn(LINE, impactLegendSwatch.informational)}>
          Only for information
        </Entry>
        <Entry swatch="w-6 border-t border-dashed border-muted-foreground">
          Indirect failures count too
        </Entry>
      </ul>
      <ul className="space-y-1.5" aria-label="Dots of a system">
        <Entry swatch={cn(DOT, "bg-muted-foreground/40")}>Left: used by</Entry>
        <Entry swatch={cn(DOT, "bg-link")}>Right: depends on</Entry>
      </ul>
      <p className="max-w-prose">
        A dashed line also warns when something behind the other system fails,
        even while that system itself still works.
      </p>
    </div>
  </Disclosure>
);
