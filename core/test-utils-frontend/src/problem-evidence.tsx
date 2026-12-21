/// <reference lib="dom" />
import type { ComponentType } from "react";
import { MemoryRouter } from "react-router";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/** Props a problem evidence slot filler receives (`ProblemEvidenceContext`). */
interface EvidenceFillerProps {
  kindId: string;
  evidence: Record<string, unknown>;
  moment: "open" | "close" | "latest";
}

/**
 * What `defineProblemEvidenceRenderer` returns, structurally (this package
 * cannot depend on `@checkstack/problems-common`).
 */
export interface ProblemEvidenceRendererLike {
  id: string;
  component?: ComponentType<EvidenceFillerProps>;
}

/**
 * Render one problem kind's evidence renderer the way the problem page does
 * (stored evidence in, parsed against the kind's schema first), inside a
 * router so renderers with links work. `empty` is true when the renderer
 * rendered nothing, which is what stored evidence that no longer matches the
 * kind's schema produces.
 *
 * ```tsx
 * const { text, empty } = renderProblemEvidence({
 *   renderer: sloBreachEvidence,
 *   evidence: { systemName: "Payments", target: 99.9, ... },
 * });
 * ```
 */
export function renderProblemEvidence({
  renderer,
  evidence,
  moment = "open",
}: {
  renderer: ProblemEvidenceRendererLike;
  evidence: Record<string, unknown>;
  moment?: EvidenceFillerProps["moment"];
}): { text: string; empty: boolean; container: HTMLElement } {
  const Component = renderer.component;
  if (!Component) throw new Error(`${renderer.id} has no component to render`);
  // A renderer may name a plugin-defined id with `DefinitionName`, which reads
  // through the query layer: give it one (no retries, no cache between renders).
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Component kindId={renderer.id} evidence={evidence} moment={moment} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    text: container.textContent ?? "",
    empty: container.innerHTML === "",
    container,
  };
}
