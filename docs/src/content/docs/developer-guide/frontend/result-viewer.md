---
title: "Result viewer"
description: "Render any ResultEnvelope with ResultViewer and ResultVerdictLine from @checkstack/ui: verdict, stages, rules, timings and body trees."
---

Every place that shows the outcome of a probe, a test, a script run or a connection check renders the same shape: a `ResultEnvelope` from `@checkstack/common`. `ResultViewer` from `@checkstack/ui` turns that envelope into one consistent, accessible view, and `ResultVerdictLine` is its one-line sibling for simple pass or fail tests. You build the envelope; the viewer handles layout, large payloads, keyboard access and rule highlights.

## The result envelope

`ResultEnvelope` (`core/common/src/result-envelope.ts`) is a serializable summary of one result. Only `verdict`, `summary` and `sections` are required.

```ts
import type { ResultEnvelope } from "@checkstack/common";

const result: ResultEnvelope = {
  verdict: "failed", // passed | degraded | failed | transportFailure | error
  summary: 'status should be "ok", got "degraded"',
  durationMs: 312,
  location: { label: "Local" },
  stage: {
    steps: [
      { id: "dns", label: "DNS", status: "ok", durationMs: 4 },
      { id: "connect", label: "Connect", status: "ok", durationMs: 18 },
      { id: "response", label: "Response", status: "ok", durationMs: 253 },
    ],
  },
  timings: { phases: [{ id: "ttfb", label: "Waiting", ms: 240 }] },
  sections: [
    {
      kind: "body",
      id: "body",
      label: "Body",
      contentType: "application/json",
      text: '{"data":{"status":"degraded"}}',
      byteLength: 30,
    },
    { kind: "headers", id: "headers", label: "Headers", entries: [["Content-Type", "application/json"]] },
  ],
  rules: [
    {
      ruleId: "status",
      field: "body",
      jsonPath: "$.data.status",
      operator: "equals",
      value: "ok",
      state: "fail",
      actual: '"degraded"',
      actualType: "string",
      location: { sectionId: "body", path: "$.data.status" },
    },
  ],
  decidedBy: ["status"],
};
```

The parts the viewer reads:

| Field | Rendered as |
| --- | --- |
| `verdict`, `summary`, `durationMs`, `location`, `environment` | The sticky verdict header (pill, one-line why, duration, chips, Copy JSON, Run again). |
| `stage` | The stage stepper (DNS, Connect, TLS, Request, Response). The failed step is marked, later steps read "not reached", and `rawError` shows in a monospace block with a copy button. |
| `rules`, `groups`, `decidedBy` | The rules panel. Failing and erroring rules come first, grouped by All / Any / None, with expected vs actual and its type. The rule in `decidedBy` is marked "decided the verdict". Skipped rules read "skipped: field not present". |
| `rules[].location` | An in-place highlight on the value at `path` inside section `sectionId`. Clicking the rule jumps to it. |
| `timings` | A waterfall plus a real `<table>` of the same numbers. |
| `sections` | One tab per section with its kind and size ("Body · JSON · 184 KB", "Headers · 12"). |

Section kinds:

- `body`: response text. JSON and XML open as a tree (XML through `fast-xml-parser`, attributes prefixed `@`), with Pretty and Raw modes. Set `binary: true` with base64 `text` for binary content; the viewer shows type, size and a hex preview of the first 256 bytes. Set `truncatedAt` when you only kept a prefix; a banner says "Showing the first 64 KB of 18.2 MB".
- `headers`: name/value pairs as a table. Names listed in `masked` get a "masked: sensitive header" note.
- `value`: any structured value (a script result, a query row) shown as a tree.
- `stream`: stdout, stderr or a log, shown as virtualized lines with ANSI escape codes stripped.

Use `simpleTestEnvelope` for a plain success or failure (connection tests).

## Render a result

```tsx
import { ResultViewer } from "@checkstack/ui";

<ResultViewer
  result={result}
  onRunAgain={() => rerun.mutate()}
  running={rerun.isPending}
/>;
```

Props:

```ts
interface ResultViewerProps {
  result: ResultEnvelope;
  mode?: "inspect" | "pick"; // default "inspect"
  onPick?: (pick: ResultPick) => void;
  compareTo?: ResultEnvelope;
  compareLabel?: string; // "the last healthy run"
  onRunAgain?: () => void;
  running?: boolean;
  density?: "comfortable" | "compact";
  renderCustomView?: (props: ResultCustomViewProps) => ReactNode | undefined;
  stickyHeader?: boolean; // default true
  className?: string;
}
```

The container carries its own `bg-card` surface, so it is safe to mount on any page.

## Pick values to build rules

In `pick` mode every scalar value in a tree becomes a real button with an accessible name like `Add rule for $.data.status, value "ok", text`. The buttons are not extra tab stops: focus a tree row and press Enter to pick it.

```tsx
<ResultViewer
  result={result}
  mode="pick"
  onPick={({ sectionId, path, value, suggestedOperator }) =>
    addRule({ field: sectionId, jsonPath: path, operator: suggestedOperator ?? "equals", value })
  }
/>
```

`suggestedOperator` follows the value type (`equals` for text and numbers, `isTrue` / `isFalse`, `isNull`, `isEmpty` / `isNotEmpty`). When the envelope lists `assertable` fields, picks of those fields also carry their `label` and `unit`.

## Compare two runs

Pass `compareTo` to show what changed: verdict, per-phase timing deltas, header changes, added / removed / changed body and value paths (arrays compare by index), and rule outcome flips. The diff is the pure, exported `diffResultEnvelopes({ before, after })`, so you can also use it outside the viewer.

```tsx
<ResultViewer result={selectedRun} compareTo={lastHealthyRun} compareLabel="the last healthy run" />
```

## Custom views

A host can supply a richer view for a known result kind (for example a collector's own viewer) through `renderCustomView`. It receives `{ mode, onPick, highlights }`. Return `undefined` to use the standard view. The call runs inside an error boundary, so a throw also falls back to the standard view. The Raw toggle always shows the standard sections.

## Simple pass or fail tests

`ResultVerdictLine` renders only the verdict and the error block. Use it for connection tests and dry runs where a full viewer is too much.

```tsx
import { ResultVerdictLine } from "@checkstack/ui";

<ResultVerdictLine result={result} />;
// "Test passed in 312 ms"
// "Test failed at Connect" + "connect ECONNREFUSED 10.0.4.12:5432" [Copy]
```

## Large payloads

- Trees are flattened to the visible rows only and rendered through `VirtualList`, so a 20,000-node body scrolls as smoothly as a small one.
- Bodies above 200 KB parse in a Web Worker; the view shows a placeholder meanwhile and falls back to parsing inline where workers are unavailable.
- Bodies above 1 MB or 20,000 nodes open in Raw, with a "Render as tree anyway" button.
- Strings longer than 500 characters are cut with a "show all" link.

## Filter and search

The filter bar above each tree takes a JSONPath (it starts with `$`) or plain text. A JSONPath runs through `queryJsonPath` from `@checkstack/common`, the same engine rules use, so "This path matches 3 values" is exactly what a rule on that path would see. Plain text counts matches; Enter and Shift+Enter step through them.

## Keyboard and screen readers

The tree follows the WAI-ARIA tree view pattern: one tab stop with roving focus, Up / Down, Right / Left to expand, collapse or move to the parent, Home / End, `*` to expand siblings, and type-ahead. Every row exposes its true `aria-level`, `aria-setsize` and `aria-posinset` even when virtualized. A failing value is linked to its rule sentence with `aria-describedby`, and a polite live region announces the verdict after a re-run.

Shortcuts work while focus is inside the viewer (press `?` for the list):

| Key | Action |
| --- | --- |
| `/` | Focus the filter |
| `e` / `Shift+E` | Expand / collapse all |
| `c` / `Shift+C` | Copy path / copy value |
| `n` / `Shift+N` | Next / previous failing value |
| `1`-`6` | Switch section |
| `r` | Run again |

Animations respect `usePerformance().isLowPower`.
