import type { ReactNode } from "react";
import type { RuleOperator } from "@checkstack/common";
import type { ResultHighlight } from "./highlights.logic";

export type ResultViewerMode = "inspect" | "pick";

/** A value the user picked to turn into a rule. */
export interface ResultPick {
  sectionId: string;
  /** Readable JSONPath of the value inside its section, e.g. `$.data.status`. */
  path: string;
  value: unknown;
  label?: string;
  unit?: string;
  suggestedOperator?: RuleOperator;
}

/** What a host's custom (per-collector) view receives. */
export interface ResultCustomViewProps {
  mode: ResultViewerMode;
  onPick?: (pick: ResultPick) => void;
  /** Values to mark: failing / erroring (and passing) rule locations. */
  highlights: ReadonlyArray<ResultHighlight>;
}

/**
 * Host hook for a custom view (e.g. a ranked slot of collector viewers).
 * Return `undefined` to fall back to the standard view. A throw is caught by
 * an error boundary and also falls back.
 */
export type RenderResultCustomView = (props: ResultCustomViewProps) => ReactNode | undefined;
