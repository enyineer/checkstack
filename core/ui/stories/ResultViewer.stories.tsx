import type { Meta, StoryObj } from "@storybook/react";
import { useState, type ReactNode } from "react";
import type { ResultEnvelope } from "@checkstack/common";
import { ResultValue, ResultViewer, ResultVerdictLine, type ResultPick } from "../src/components/ResultViewer";
import { ImageStrip } from "../src/components/ResultViewer/ImageStrip";

const meta: Meta<typeof ResultViewer> = {
  title: "Components/Data/ResultViewer",
  component: ResultViewer,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ResultViewer>;

const jsonBody = JSON.stringify({
  data: {
    status: "degraded",
    version: "4.2.1",
    uptimeSeconds: 864_000,
    regions: [
      { id: "eu-west", healthy: true, latencyMs: 41 },
      { id: "us-east", healthy: false, latencyMs: 812 },
    ],
    note: "x".repeat(700),
  },
});

const httpResult: ResultEnvelope = {
  verdict: "failed",
  summary: 'status should be "ok", got "degraded"',
  durationMs: 312,
  location: { label: "Local" },
  environment: { id: "prod", label: "Production" },
  stage: {
    steps: [
      { id: "dns", label: "DNS", status: "ok", durationMs: 4 },
      { id: "connect", label: "Connect", status: "ok", durationMs: 18 },
      { id: "tls", label: "TLS", status: "ok", durationMs: 36 },
      { id: "request", label: "Request", status: "ok", durationMs: 1 },
      { id: "response", label: "Response", status: "ok", durationMs: 253 },
    ],
  },
  timings: {
    phases: [
      { id: "dns", label: "DNS", ms: 4 },
      { id: "connect", label: "Connect", ms: 18 },
      { id: "tls", label: "TLS", ms: 36 },
      { id: "ttfb", label: "Waiting", ms: 240 },
      { id: "download", label: "Download", ms: 14 },
    ],
    totalMs: 312,
  },
  sections: [
    {
      kind: "body",
      id: "body",
      label: "Body",
      contentType: "application/json",
      text: jsonBody,
      byteLength: jsonBody.length,
    },
    {
      kind: "headers",
      id: "headers",
      label: "Headers",
      entries: [
        ["Content-Type", "application/json"],
        ["Cache-Control", "no-store"],
        ["Set-Cookie", "****"],
      ],
      masked: ["set-cookie"],
    },
  ],
  rules: [
    {
      ruleId: "status-code",
      field: "statusCode",
      label: "Status code",
      operator: "equals",
      value: 200,
      state: "pass",
      actual: "200",
      actualType: "number",
    },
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
    {
      ruleId: "us-latency",
      groupId: "regions",
      field: "body",
      jsonPath: "$.data.regions[1].latencyMs",
      operator: "lessThan",
      value: 500,
      state: "fail",
      actual: "812",
      actualType: "number",
      location: { sectionId: "body", path: "$.data.regions[1].latencyMs" },
    },
    {
      ruleId: "eu-latency",
      groupId: "regions",
      field: "body",
      jsonPath: "$.data.regions[0].latencyMs",
      operator: "lessThan",
      value: 500,
      state: "pass",
      actual: "41",
      actualType: "number",
      location: { sectionId: "body", path: "$.data.regions[0].latencyMs" },
    },
    {
      ruleId: "build",
      field: "body",
      jsonPath: "$.data.build",
      operator: "exists",
      state: "skipped",
    },
  ],
  groups: [
    { groupId: "regions", mode: "all", label: "Region latency", severity: "degraded", state: "fail" },
  ],
  decidedBy: ["status"],
};

const Frame = ({ children }: { children: ReactNode }) => (
  <div className="max-w-4xl">{children}</div>
);

export const Json: Story = {
  render: () => (
    <Frame>
      <ResultViewer result={httpResult} onRunAgain={() => {}} />
    </Frame>
  ),
};

const xmlBody = `<?xml version="1.0"?>
<health version="2">
  <component name="db"><status>UP</status><latency unit="ms">12</latency></component>
  <component name="cache"><status>DOWN</status></component>
</health>`;

export const Xml: Story = {
  render: () => (
    <Frame>
      <ResultViewer
        result={{
          verdict: "passed",
          summary: "All rules passed",
          durationMs: 88,
          sections: [
            {
              kind: "body",
              id: "body",
              label: "Body",
              contentType: "application/xml",
              text: xmlBody,
              byteLength: xmlBody.length,
            },
          ],
        }}
      />
    </Frame>
  ),
};

function hugeBody(): string {
  const items = Array.from({ length: 40_000 }, (_, index) => ({
    id: index,
    name: `item-${index}`,
    tags: ["a", "b", "c"],
    ok: index % 7 !== 0,
  }));
  return JSON.stringify({ items });
}

export const Huge: Story = {
  render: () => {
    const text = hugeBody();
    return (
      <Frame>
        <ResultViewer
          result={{
            verdict: "passed",
            summary: "Large response",
            durationMs: 2140,
            sections: [
              {
                kind: "body",
                id: "body",
                label: "Body",
                contentType: "application/json",
                text,
                byteLength: 18.2 * 1024 * 1024,
                truncatedAt: text.length,
              },
            ],
          }}
        />
      </Frame>
    );
  },
};

const pngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

export const Binary: Story = {
  render: () => (
    <Frame>
      <ResultViewer
        result={{
          verdict: "passed",
          summary: "Image served",
          sections: [
            {
              kind: "body",
              id: "body",
              label: "Body",
              contentType: "image/png",
              text: pngBase64,
              byteLength: 70,
              binary: true,
            },
          ],
        }}
      />
    </Frame>
  ),
};

const transportFailure: ResultEnvelope = {
  verdict: "transportFailure",
  summary: "Could not connect to db.internal:5432",
  durationMs: 3004,
  stage: {
    steps: [
      { id: "dns", label: "DNS", status: "ok", durationMs: 3 },
      { id: "connect", label: "Connect", status: "failed", durationMs: 3001 },
      { id: "tls", label: "TLS", status: "notReached" },
      { id: "request", label: "Request", status: "notReached" },
      { id: "response", label: "Response", status: "notReached" },
    ],
    rawError: "connect ECONNREFUSED 10.0.4.12:5432",
  },
  sections: [],
};

export const TransportFailure: Story = {
  render: () => (
    <Frame>
      <ResultViewer result={transportFailure} onRunAgain={() => {}} />
    </Frame>
  ),
};

export const ScriptOutput: Story = {
  render: () => (
    <Frame>
      <ResultViewer
        result={{
          verdict: "passed",
          summary: "Script returned success",
          durationMs: 512,
          sections: [
            { kind: "value", id: "result", label: "Result", value: { success: true, value: 42, checked: ["a", "b"] } },
            {
              kind: "stream",
              id: "stdout",
              label: "stdout",
              stream: "stdout",
              text: "\u001B[32m✔\u001B[0m connected\n\u001B[33mwarn\u001B[0m slow query (812 ms)\ndone",
            },
            { kind: "stream", id: "stderr", label: "stderr", stream: "stderr", text: "" },
          ],
        }}
      />
    </Frame>
  ),
};

export const RuleHighlights: Story = {
  render: () => (
    <Frame>
      <ResultViewer result={httpResult} density="compact" />
    </Frame>
  ),
};

function PickDemo() {
  const [picks, setPicks] = useState<ResultPick[]>([]);
  return (
    <Frame>
      <ResultViewer
        result={httpResult}
        mode="pick"
        onPick={(pick) => setPicks((all) => [...all, pick])}
        describePick={(pick) => `${pick.label ?? pick.path} should be ${JSON.stringify(pick.value)}`}
      />
      <pre className="mt-2 whitespace-pre-wrap break-words rounded border border-border bg-card p-2 text-xs">
        {picks.length === 0
          ? "Click a value for the suggested rule (Shift+click adds it directly)"
          : JSON.stringify(picks, null, 2)}
      </pre>
    </Frame>
  );
}

export const PickMode: Story = {
  render: () => <PickDemo />,
};

const lastHealthy: ResultEnvelope = {
  ...httpResult,
  verdict: "passed",
  summary: "All rules passed",
  durationMs: 140,
  timings: {
    phases: [
      { id: "dns", label: "DNS", ms: 4 },
      { id: "connect", label: "Connect", ms: 17 },
      { id: "tls", label: "TLS", ms: 35 },
      { id: "ttfb", label: "Waiting", ms: 75 },
      { id: "download", label: "Download", ms: 9 },
    ],
  },
  sections: [
    {
      kind: "body",
      id: "body",
      label: "Body",
      contentType: "application/json",
      text: jsonBody.replace('"degraded"', '"ok"').replace("812", "60"),
      byteLength: jsonBody.length,
    },
    {
      kind: "headers",
      id: "headers",
      label: "Headers",
      entries: [
        ["Content-Type", "application/json"],
        ["Cache-Control", "max-age=60"],
      ],
    },
  ],
  rules: httpResult.rules?.map((rule) => ({ ...rule, state: rule.state === "skipped" ? "skipped" : "pass" })),
  decidedBy: [],
};

export const CompareToLastHealthy: Story = {
  render: () => (
    <Frame>
      <ResultViewer result={httpResult} compareTo={lastHealthy} compareLabel="the last healthy run" />
    </Frame>
  ),
};

export const CustomViewFallback: Story = {
  render: () => (
    <Frame>
      <ResultViewer
        result={httpResult}
        renderCustomView={() => {
          throw new Error("custom viewer crashed");
        }}
      />
    </Frame>
  ),
};

export const VerdictLine: Story = {
  render: () => (
    <div className="flex max-w-md flex-col gap-4">
      <ResultVerdictLine result={{ verdict: "passed", summary: "Connected", durationMs: 312 }} />
      <ResultVerdictLine result={transportFailure} />
    </div>
  ),
};

/** A structured value without a verdict (artifact data, log attributes, previews). */
export const ValueOnly: Story = {
  render: () => (
    <div className="max-w-xl">
      <ResultValue
        label="Attributes"
        value={{ service: "checkout", http: { status: 502, route: "/pay" }, retries: [1, 2], traceId: null }}
      />
    </div>
  ),
};

/** A drawn page (1280 x 720 PNG, base64) standing in for a real screenshot. Needs a browser canvas. */
const pageShot = ({ title, accent }: { title: string; accent: string }): string => {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.fillStyle = "#f5f5f4";
  context.fillRect(0, 0, 1280, 720);
  context.fillStyle = "#1c1917";
  context.fillRect(0, 0, 1280, 64);
  context.fillStyle = "#fafaf9";
  context.font = "24px sans-serif";
  context.fillText(title.slice(0, 60), 40, 42);
  context.fillStyle = accent;
  context.fillRect(440, 300, 400, 48);
  return canvas.toDataURL("image/png").replace("data:image/png;base64,", "");
};

const screenshot = ({ id, label, accent }: { id: string; label: string; accent: string }) => ({
  kind: "body" as const,
  id,
  label: `Screenshots · ${label}`,
  text: pageShot({ title: label, accent }),
  byteLength: 640,
  contentType: "image/png",
  binary: true as const,
});

/**
 * A browser check's per-step screenshots (captured image sections) show as ONE
 * strip of labeled thumbnails. Click a thumbnail for the lightbox.
 */
export const ScreenshotStrip: Story = {
  render: () => (
    <Frame>
      <ResultViewer
        result={{
          verdict: "failed",
          summary: "Step 3 failed: no element matched button 'Sign in'",
          sections: [
            { kind: "value", id: "e1", label: "Browser flow", value: { passed: false, failedStep: "sign_in" } },
            screenshot({ id: "e1:screenshots:1", label: "1. Go to https://app.example.com/login", accent: "#57534e" }),
            screenshot({ id: "e1:screenshots:2", label: "2. Type into field labeled 'Email address'", accent: "#78716c" }),
            screenshot({ id: "e1:screenshots:3", label: "3. Click button 'Sign in'", accent: "#b91c1c" }),
          ],
        }}
      />
    </Frame>
  ),
};

/** The strip on its own: labeled thumbnails of fixed height, a lightbox on click. */
export const ImageStripOnly: Story = {
  render: () => (
    <div className="max-w-2xl">
      <ImageStrip
        images={[
          { id: "a", label: "1. Go to https://app.example.com", src: `data:image/png;base64,${pageShot({ title: "Home", accent: "#57534e" })}`, byteLength: 4096 },
          { id: "b", label: "2. Click button 'Pricing'", src: `data:image/png;base64,${pageShot({ title: "Pricing", accent: "#1d4ed8" })}`, byteLength: 4300 },
        ]}
      />
    </div>
  ),
};

/**
 * Fields the producer described: the name instead of the stored key, the words
 * for a stored value, and a long text that wraps in a narrow place.
 */
export const DescribedFieldsWrap: Story = {
  render: () => (
    <div className="w-72">
      <ResultViewer
        result={{
          verdict: "failed",
          summary: "Could not connect to checkout.example.com",
          sections: [
            {
              kind: "value",
              id: "metrics",
              label: "Result",
              value: {
                statusText: "Service Unavailable",
                failureClass: "transport",
                errorMessage: "Could not connect to https://checkout.example.com/health: connection refused",
              },
            },
          ],
          assertable: [
            { field: "statusText", label: "Status text", symptom: "had an unexpected value", kind: "string", sectionId: "metrics" },
            {
              field: "failureClass",
              label: "Kind of failure",
              symptom: "failed",
              kind: "string",
              enumLabels: { transport: "Could not connect" },
              sectionId: "metrics",
            },
            { field: "errorMessage", label: "Error message", symptom: "had an unexpected value", kind: "string", sectionId: "metrics" },
          ],
        }}
      />
    </div>
  ),
};
