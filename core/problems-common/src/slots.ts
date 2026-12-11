import { createElement, type ComponentType } from "react";
import { createSlot, createSlotExtension, type Extension } from "@checkstack/frontend-api";
import type { ProblemEvidence, ProblemKey, ProblemKind } from "./kind";
import type { ProblemDetail } from "./schemas";

/** Which frozen evidence a renderer is showing. */
export type ProblemEvidenceMoment = "open" | "close" | "latest";

/** Context of a {@link ProblemEvidenceSlot} filler (untyped on the wire). */
export interface ProblemEvidenceContext {
  kindId: string;
  evidence: ProblemEvidence;
  moment: ProblemEvidenceMoment;
}

/** Metadata of a {@link ProblemEvidenceSlot} filler: the kind it renders. */
export interface ProblemEvidenceMetadata {
  kindId: string;
}

/**
 * Evidence renderers on the problem page, one per kind. Do not fill it by hand:
 * use {@link defineProblemEvidenceRenderer}, which types the props from the
 * kind and parses the stored evidence first. Kinds without a renderer show
 * their evidence as a table.
 */
export const ProblemEvidenceSlot = createSlot<ProblemEvidenceContext, ProblemEvidenceMetadata>(
  "problems.evidence",
);

/** Props a kind's evidence renderer receives, typed from the kind. */
export interface ProblemEvidenceRendererProps<TEvidence extends ProblemEvidence> {
  evidence: TEvidence;
  moment: ProblemEvidenceMoment;
}

/**
 * The evidence renderer of one kind, for `createFrontendPlugin({ extensions })`.
 * The evidence prop is typed from the kind; stored evidence that no longer
 * matches the kind's schema (an older release) renders nothing, and the page
 * falls back to the table.
 *
 * ```tsx
 * export const queueStuckEvidence = defineProblemEvidenceRenderer(
 *   queueStuckProblem,
 *   ({ evidence }) => <Stat label="Depth" value={evidence.depth} />,
 * );
 * ```
 */
export function defineProblemEvidenceRenderer<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
>(
  kind: ProblemKind<TKey, TEvidence>,
  Renderer: ComponentType<ProblemEvidenceRendererProps<TEvidence>>,
): Extension<typeof ProblemEvidenceSlot> {
  const Parsed = ({ evidence, moment }: ProblemEvidenceContext) => {
    const parsed = kind.evidence.safeParse(evidence);
    if (!parsed.success) return null;
    return createElement(Renderer, { evidence: parsed.data, moment });
  };
  Parsed.displayName = `ProblemEvidence(${kind.kindId})`;
  return createSlotExtension(ProblemEvidenceSlot, {
    id: `problems.evidence.${kind.kindId}`,
    metadata: { kindId: kind.kindId },
    component: Parsed,
  });
}

/** Context of a {@link ProblemActionsSlot} filler. */
export interface ProblemActionsContext {
  problem: ProblemDetail;
}

/**
 * Actions in the problem page header, next to Follow (e.g. "Open incident"
 * from incident-frontend). A filler gates itself on its own contract.
 */
export const ProblemActionsSlot = createSlot<ProblemActionsContext>("problems.detail.actions");
