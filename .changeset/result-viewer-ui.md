---
"@checkstack/ui": minor
---

Add `ResultViewer` and `ResultVerdictLine`, the shared way to show any `ResultEnvelope`.

- `ResultViewer` renders a sticky verdict header (Copy JSON, Run again), the transport stage stepper with the raw error, a rules panel (failing first, grouped All / Any / None, expected vs actual, "decided the verdict"), a timing waterfall with a table, and one tab per section.
- Bodies open as a JSON or XML tree, Pretty or Raw; headers as a table with masked-header notes; values as trees; streams as virtualized lines with ANSI codes stripped; binary bodies as a hex preview. Truncated payloads show a banner.
- Failing rule values are highlighted in place and linked to their rule sentence. `mode="pick"` turns scalar values into "Add rule for ..." buttons (`onPick`). `compareTo` shows a structural diff (`diffResultEnvelopes`, exported). `renderCustomView` lets a host supply its own view with an error-boundary fallback.
- Large bodies parse in a Web Worker and every tree and line list is virtualized; bodies over 1 MB or 20,000 nodes open in Raw.
- The tree follows the WAI-ARIA tree view pattern (roving focus, true level / set size / position under virtualization, type-ahead) and the viewer has scoped shortcuts listed under `?`.
- `ResultVerdictLine` is the one-line form for simple tests: "Test passed in 312 ms" or "Test failed at Connect" with the raw error and a copy button.
- `VirtualList` gains an optional `focusable` prop (default `true`) so rows that manage their own focus keep a single tab stop.
