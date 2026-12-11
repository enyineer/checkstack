export { ResultViewer, type ResultViewerProps } from "./ResultViewer";
export { ResultVerdictLine, type ResultVerdictLineProps } from "./Panels";
export { ResultValue, type ResultValueProps } from "./ResultValue";
export type {
  ResultPick,
  ResultViewerMode,
  ResultCustomViewProps,
  RenderResultCustomView,
} from "./types";
export type { ResultHighlight, HighlightVerdict } from "./highlights.logic";
export { highlightsFromRules, verdictSentence, suggestOperator } from "./highlights.logic";
export {
  diffResultEnvelopes,
  diffValues,
  type ResultDiff,
  type ValueChange,
  type HeaderChange,
  type TimingChange,
  type RuleFlip,
} from "./diff.logic";
