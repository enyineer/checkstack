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
| `itemErrors` | One line per check item that failed on its own (`{ itemId, itemLabel?, message }`), above the rules: "Inline script failed: Disk almost full". Health-check runs fill it from each item's collector error, so Test now and stored runs read the same. |
| `timings` | One list: per phase its name, waterfall bar and duration, then the total. |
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
  describePick?: (pick: ResultPick) => string; // the popover's rule sentence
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

In `pick` mode every scalar value in a tree, and every unmasked header value, becomes pickable. A header value is a real button with an accessible name like `Add rule for header Content-Type, value "application/json", text`. A tree value is a clickable span instead, because its `treeitem` row owns the keyboard (a button inside a tree row would be a nested interactive control). Picking is a two-step gesture so a stray click never adds a rule:

- **Click** a value: a small popover opens, anchored to the value, with the suggested rule sentence and **Add rule** (focused) and **Cancel**. **Add rule** calls `onPick`; Escape or a click outside closes it.
- **Shift+click** a value: `onPick` is called directly, without the popover.

Tree values add no tab stops. In the tree, focus a row and press **Enter** to open its popover, or **Shift+Enter** to add the rule directly. When the popover closes, focus returns to the tree row.

```tsx
<ResultViewer
  result={result}
  mode="pick"
  describePick={(pick) => describePickedRule({ pick, entryIds, assertableOf })}
  onPick={({ sectionId, path, value, suggestedOperator }) =>
    addRule({ field: sectionId, jsonPath: path, operator: suggestedOperator ?? "equals", value })
  }
/>
```

`describePick` supplies the sentence the popover shows; pass the same sentence your `onPick` will produce, so what the user confirms is what gets added. Without it the popover shows `defaultPickSentence(pick)` (exported from `@checkstack/ui`), built with `ruleSentence` from `@checkstack/common`, the one rule-sentence implementation every surface uses: numbers are never quoted, a JSONPath reads as a field (`Field data.ok is true`) and a multi-value path always says its quantifier (`Every value of field items[*].ok in the response body is true`). `ResultValue` takes the same `describePick` prop, and `PickableValue` is the building block for a custom viewer that wants the same popover.

`suggestedOperator` follows the value type (`equals` for text and numbers, `isTrue` / `isFalse`, `isNull`, `isEmpty` / `isNotEmpty`); a number with a `unit` is a measurement and gets `lessThan` a headroom bound (`suggestMeasuredBound`: about 2.5x the reading, rounded up). When the envelope lists `assertable` fields, picks of those fields also carry their `label` and `unit`. In the health check editor, `ruleFromPick` (`@checkstack/healthcheck-frontend`) turns a pick into a rule whose id is unique within the target check item and whose operator and "compare as" type suit the value (numbers compare as numbers, text as text, booleans with is true / is false), and `describePickedRule` gives the matching popover sentence. A pick of a measured field (`duration`, `bytes`, `percent`, or a number with a unit) becomes `is less than` a headroom bound rather than equality with the reading.

The rules panel shows each outcome with `outcomeSentence` (the same sentence) and `outcomePresentation`, which reads a group member in its group's terms: inside **None of** a member that holds is **Matched (counts against)** and one that does not is **Did not match**, both neutral; a miss inside a passing **Any of** is **Did not hold**. The detail line says only what was seen (`Got 200 (number).`).

## Compare two runs

Pass `compareTo` to show what changed: verdict, per-phase timing deltas, header changes, added / removed / changed body and value paths (arrays compare by index), and rule outcome flips. The diff is the pure, exported `diffResultEnvelopes({ before, after })`, so you can also use it outside the viewer.

```tsx
<ResultViewer result={selectedRun} compareTo={lastHealthyRun} compareLabel="the last healthy run" />
```

## Custom views

A host can supply a richer view for a known result kind (for example a collector's own viewer) through `renderCustomView`. It receives `{ mode, onPick, highlights, standard }`, where `standard` is the standard sections view, so a custom view can render its own part above the generic one instead of replacing it. Return `undefined` to use the standard view alone. The call runs inside an error boundary, so a throw also falls back to the standard view. The Raw toggle always shows the standard sections.

```tsx
<ResultViewer
  result={result}
  renderCustomView={({ standard }) => (
    <>
      <CertificateChain value={tlsResult} />
      {standard}
    </>
  )}
/>
```

### Collector viewers through `ResultViewerSlot`

Health-check collectors name a viewer kind on their result contract (`defineCollectorResult({ viewer: tlsCertificateChainViewer })`). The kinds live in `@checkstack/healthcheck-common` (`tlsCertificateChainViewer`, `dnsRecordsViewer`, `sqlResultGridViewer`); each is typed with the result shape it reads, so a collector whose result lacks those fields cannot pick it.

The frontend renders a kind through `ResultViewerSlot`. Any plugin can fill it; the filler with the highest `rank` for a `viewerKind` wins, and the first registered wins a tie. The built-in TLS, DNS and SQL viewers register at rank 0, so a plugin can replace one by registering at rank 1:

```tsx
import { ResultViewerSlot } from "@checkstack/healthcheck-common";

ext.slot(ResultViewerSlot, {
  id: "my-plugin.better-sql-grid",
  metadata: { viewerKind: "healthcheck.sqlResultGrid", precedence: 1 },
  load: () => import("./BetterSqlGrid"),
});
```

A filler receives `{ entryId, label, value, mode, onPick, failingPaths }`: `value` is the collector's result fields (the envelope's value section with the same id as the collector entry), `onPick` turns a value into a rule in pick mode, and `failingPaths` marks values a rule failed on. Parse `value` with zod: stored results are dynamic data. Captured detail such as the TLS `chain` or the SQL `rows` arrives as JSON text in an ephemeral field; read it leniently and drop entries that do not parse.

In `@checkstack/healthcheck-frontend`, `useCollectorCustomView({ result, viewerKinds })` builds the `renderCustomView` for a run or a Test now result: it renders each collector's winning filler (lazy-loaded) above `standard`. The run detail and the editor's Test now both use it. For a worked example of a pickable filler, see [Extend the health check editor](/checkstack/developer-guide/frontend/extend-health-check-editor/).

### Script test panel

`ScriptTestPanel` (`@checkstack/ui`) renders a script test run through `ResultViewer`. By default an error or timeout fails the run. A host with its own semantics passes `toEnvelope` (map the run to an envelope), `outcomeNote` (one line on how to read the result) and `onPick` (pick mode). The health-check script collectors use this: a non-zero exit is a completed run whose `exitCode` the rules grade, and the returned fields land in a pickable **Result** section.

```tsx
<ScriptTestPanel
  onRun={run}
  toEnvelope={(result) => collectorScriptEnvelope({ kind: "shell", run: result })}
  outcomeNote="A non-zero exit code is a result your rules grade."
  onPick={addRuleFromPick}
/>
```

## Pictures

A binary body section with an `image/png`, `image/jpeg`, `image/webp` or `image/gif` content type (the bytes as base64 in `text`) is a picture. The viewer groups consecutive pictures into ONE tab named "Screenshots", with a labeled thumbnail per picture and a lightbox (Previous, Next and the arrow keys) instead of a hex dump per picture. The caption is the part of the section label after its last ` · `, so label each image section `<field> · <what it shows>`. Thumbnails have a fixed height and load lazily, so a dozen screenshots never stretch the page. A collector gets this by marking a result field `x-capture-images` (the browser check's per-step screenshots do); it needs no custom viewer.

```ts
const screenshots = healthResultString({
  "x-ephemeral": true,
  "x-capture-images": true, // the value is a JSON array of { label, mimeType, base64, width, height }
});
```

A picture that could not be taken or kept is never left out. Put `{ label, omitted: { reason, message } }` in the array in its place (`reason` is one of `IMAGE_OMISSION_REASONS` from `@checkstack/healthcheck-common`, `message` a sentence such as "larger than the 180 KB limit"). The run store keeps it as an `imageOmitted` capture section, the envelope carries it as a binary body section with `omitted: "No screenshot: <message>"` and an empty `text`, and the strip draws a dashed placeholder tile of the same size as a picture, so the strip never silently shows fewer tiles than there were steps. The store caps a field at `CAPTURE_IMAGES_MAX_COUNT` images and `CAPTURE_IMAGES_MAX_BYTES` bytes (also exported from `@checkstack/healthcheck-common`); a producer keeps its own budgets under them, and what goes over the cap is recorded as an `over-storage-limit` omission.

## Structured values without a verdict

`ResultValue` is the value tree of the viewer without a verdict: typed colors, filter, copy, keyboard navigation, virtualization and a Raw toggle. Use it for data that is not a test result, such as artifact data, log attributes, AI payloads, example responses or a usage report. It carries its own `bg-card` surface.

```tsx
import { ResultValue } from "@checkstack/ui";

<ResultValue value={event.attributes} label="Attributes" hideLabel />;
```

Never hand-roll a `<pre>{JSON.stringify(...)}</pre>` block or a read-only `CodeEditor` for a result or a payload: use `ResultViewer`, `ResultVerdictLine` or `ResultValue`.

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

The tree follows the WAI-ARIA tree view pattern (`role="tree"` with `treeitem` rows and `aria-expanded` on containers): one tab stop with roving focus, Up / Down, Right / Left to expand, collapse or move to the parent, Home / End, `*` to expand siblings, and type-ahead. Enter toggles a container; on a value in pick mode it opens the "add rule" popover, and Shift+Enter adds the rule directly. Every row exposes its true `aria-level`, `aria-setsize` and `aria-posinset` even when virtualized. A failing value is linked to its rule sentence with `aria-describedby`, and a polite live region announces the verdict after a re-run.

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
