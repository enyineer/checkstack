import React, { Suspense, type ComponentType } from "react";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  ResultViewerSlot,
  pickResultViewerFiller,
  type ResultViewerSlotContext,
} from "@checkstack/healthcheck-common";
import type { ResultEnvelope } from "@checkstack/common";
import type { RenderResultCustomView } from "@checkstack/ui";
import { customViewTargets } from "./custom-view.logic";

type ViewerComponent = ComponentType<ResultViewerSlotContext>;
type ViewerLoader = () => Promise<{ default: ViewerComponent }>;

// Stable lazy component per filler, rebuilt only when its loader changes.
const lazyViewers = new Map<string, { load: ViewerLoader; component: ViewerComponent }>();

function lazyViewer({ id, load }: { id: string; load: ViewerLoader }): ViewerComponent {
  const cached = lazyViewers.get(id);
  if (cached?.load === load) return cached.component;
  const Lazy = React.lazy(load);
  const component: ViewerComponent = (props) => (
    <Suspense fallback={null}>
      <Lazy {...props} />
    </Suspense>
  );
  lazyViewers.set(id, { load, component });
  return component;
}

/**
 * Build the `renderCustomView` of a `ResultViewer` from the ranked
 * `ResultViewerSlot`: each collector section whose collector names a viewer
 * kind renders with the highest-ranked filler for it, above the standard
 * sections (which stay, so nothing is lost when only some collectors have a
 * custom view). No matching collector returns `undefined`: the generic view.
 *
 * @param viewerKinds collector entry id -> viewer kind id (from the
 *   collector's result contract, `CollectorDto.result.viewer`).
 */
export function useCollectorCustomView({
  result,
  viewerKinds,
}: {
  result: ResultEnvelope | undefined;
  viewerKinds: ReadonlyMap<string, string>;
}): RenderResultCustomView | undefined {
  const fillers = useSlotExtensions(ResultViewerSlot);
  const targets = result
    ? customViewTargets({ sections: result.sections, viewerKinds }).flatMap((target) => {
        const filler = pickResultViewerFiller({ fillers, viewerKind: target.viewerKind });
        if (!filler) return [];
        const Component =
          filler.component ??
          (filler.load ? lazyViewer({ id: filler.id, load: filler.load }) : undefined);
        return Component ? [{ ...target, fillerId: filler.id, Component }] : [];
      })
    : [];
  if (targets.length === 0) return undefined;

  return ({ mode, onPick, highlights, standard }) => (
    <div className="flex flex-col gap-3">
      {targets.map(({ sectionId, label, value, fillerId, Component }) => (
        <Component
          key={`${sectionId}:${fillerId}`}
          entryId={sectionId}
          label={label}
          value={value}
          mode={mode}
          {...(onPick ? { onPick } : {})}
          failingPaths={highlights
            .filter((highlight) => highlight.sectionId === sectionId && highlight.verdict !== "pass")
            .map((highlight) => highlight.path)}
        />
      ))}
      {standard}
    </div>
  );
}
