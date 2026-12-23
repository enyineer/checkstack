/// <reference lib="dom" />
import type { ComponentType } from "react";
import { MemoryRouter } from "react-router";
import { render } from "@testing-library/react";
import { AppQueryClient } from "@checkstack/frontend-api/host";
import { QueryClientProvider } from "@tanstack/react-query";
import path from "node:path";
import { definitionIdPattern } from "./id-leak";
import { shippedPluginIds } from "./plugin-ids";
import { registerTestDisplayNames, type TestDisplayNames } from "./test-display-names";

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

let cachedPattern: RegExp | undefined | null = null;

/** The `<pluginId>.<slug>` matcher for this checkout's plugins (cached). */
function definitionIdMatcher(): RegExp | undefined {
  if (cachedPattern === null) {
    const source = definitionIdPattern({
      pluginIds: shippedPluginIds({ root: path.join(import.meta.dir, "..", "..", "..") }),
    });
    cachedPattern = source ? new RegExp(source, "g") : undefined;
  }
  return cachedPattern;
}

function visibleTextNodes({ root }: { root: Node }): string[] {
  const out: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      if (node.nodeValue) out.push(node.nodeValue);
      return;
    }
    for (const child of node.childNodes) walk(child);
  };
  walk(root);
  return out;
}

/**
 * Throw when rendered text shows a plugin-defined id (`metricstream.metric-window`).
 * A user reads the definition's display name, never its id (DESIGN.md R6); the
 * renderer must resolve names through `<DefinitionName/>` or a payload field.
 * Ids inside `[data-id-display]` (shown on purpose) are ignored.
 *
 * @public A test of a component that renders definitions checks that no raw id is
 * shown.
 */
export function assertNoDefinitionIdLeak({
  container,
  label,
}: {
  container: HTMLElement;
  label: string;
}): void {
  const matcher = definitionIdMatcher();
  if (!matcher) return;
  const clone = container.cloneNode(true) as HTMLElement;
  for (const exempt of clone.querySelectorAll("[data-id-display]:not([data-id-display='key'])")) {
    exempt.remove();
  }
  // Text nodes joined by a newline: `textContent` glues neighbouring elements
  // ("healthcheck-http.request" + "Status code"), which hides an id behind the
  // text that follows it.
  const text = visibleTextNodes({ root: clone }).join("\n");
  const leaks = [...new Set(text.match(matcher))];
  if (leaks.length > 0) {
    throw new Error(
      `${label} rendered plugin-defined id(s) as text: ${leaks.join(", ")}. Show the display name (<DefinitionName/>) instead.`,
    );
  }
}

/**
 * Render one problem kind's evidence renderer the way the problem page does
 * (stored evidence in, parsed against the kind's schema first), inside a
 * router so renderers with links work. `empty` is true when the renderer
 * rendered nothing, which is what stored evidence that no longer matches the
 * kind's schema produces.
 *
 * ```tsx
 * const queueLagEvidence = defineProblemEvidenceRenderer({
 *   scope: ext,
 *   kind: queueLagProblem,
 *   component: ({ evidence }) => <p>{evidence.pending} jobs waiting</p>,
 * });
 * const { text, empty } = renderProblemEvidence({
 *   renderer: queueLagEvidence,
 *   evidence: { pending: 120, lagSeverity: "warning", warningThreshold: 100, criticalThreshold: 500 },
 * });
 * ```
 */
export function renderProblemEvidence({
  renderer,
  evidence,
  moment = "open",
  displayNames,
}: {
  renderer: ProblemEvidenceRendererLike;
  evidence: Record<string, unknown>;
  moment?: EvidenceFillerProps["moment"];
  /** Names for the plugin-defined ids the renderer shows (see {@link registerTestDisplayNames}); removed again after the render. */
  displayNames?: TestDisplayNames;
}): { text: string; empty: boolean; container: HTMLElement } {
  const restoreNames = displayNames ? registerTestDisplayNames({ namespaces: displayNames }) : undefined;
  const Component = renderer.component;
  if (!Component) throw new Error(`${renderer.id} has no component to render`);
  // A renderer may name a plugin-defined id with `DefinitionName`, which reads
  // through the query layer: give it one (no retries, no cache between renders).
  const queryClient = new AppQueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Component kindId={renderer.id} evidence={evidence} moment={moment} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    // id-display: names the renderer in a test failure message, not UI
    assertNoDefinitionIdLeak({ container, label: `Evidence renderer ${renderer.id}` });
  } finally {
    restoreNames?.();
  }
  return {
    text: container.textContent ?? "",
    empty: container.innerHTML === "",
    container,
  };
}
