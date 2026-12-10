import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import {
  telemetryAccess,
  type SourceTypeDescriptor,
  type TelemetrySource,
} from "@checkstack/telemetry-common";

// Snapshot the real module before mocking so it can be restored.
const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { StreamSourcesSection } = await import("./StreamSourcesSection");

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const OPERATE = ruleId(telemetryAccess.operate);
const MANAGE = ruleId(telemetryAccess.manage);
const CREDENTIAL = ruleId(telemetryAccess.credential.manage);

const descriptor = {
  id: "demo.poller",
  ownerPluginId: "demo",
  displayName: "Poller",
  description: "",
  signals: ["metrics"],
  modes: ["pull", "webhook"],
  configSchema: { type: "object", properties: {} },
  supportsSatellite: false,
  pull: { defaultIntervalSeconds: 60, minIntervalSeconds: 10 },
} as unknown as SourceTypeDescriptor;

const source = {
  id: "src-1",
  sourceTypeId: "demo.poller",
  name: "Prod poller",
  description: null,
  config: {},
  storedSecretFields: [],
  bindings: [],
  bindingStreamNames: {},
  enabled: true,
  intervalSeconds: null,
  createdAt: new Date("2026-07-01T00:00:00Z"),
  updatedAt: new Date("2026-07-01T00:00:00Z"),
  lastRunAt: null,
  lastError: null,
  consecutiveFailures: 0,
} as unknown as TelemetrySource;

function renderSection() {
  return render(
    <ToastProvider>
<ConfirmProvider>
      <StreamSourcesSection signal="metrics" streamId="stream-1" />
    </ConfirmProvider>
</ToastProvider>,
  );
}

describe("StreamSourcesSection: test and rotate controls", () => {
  beforeEach(() => {
    harness.reset();
    harness.setQueryData({
      "telemetry.listSourceTypes": { sourceTypes: [descriptor] },
      "telemetry.listSources": { sources: [source] },
    });
  });

  it("shows neither test nor rotate to a reader", () => {
    harness.hold(["telemetry.source.read"]);
    const { queryByText, queryByLabelText } = renderSection();
    expect(queryByText("Test connection")).toBeNull();
    expect(queryByLabelText("Rotate webhook secret")).toBeNull();
    expect(queryByLabelText("Edit source")).toBeNull();
  });

  it("lets an operator test the connection without editing or rotating", () => {
    harness.hold([OPERATE]);
    const { queryByText, queryByLabelText } = renderSection();
    expect(queryByText("Test connection")).not.toBeNull();
    expect(queryByLabelText("Edit source")).toBeNull();
    expect(queryByLabelText("Rotate webhook secret")).toBeNull();
  });

  it("does not let a source manager rotate a credential without the admin rule", () => {
    harness.hold([MANAGE]);
    const { queryByText, queryByLabelText } = renderSection();
    expect(queryByLabelText("Edit source")).not.toBeNull();
    expect(queryByText("Test connection")).not.toBeNull();
    expect(queryByLabelText("Rotate webhook secret")).toBeNull();
  });

  it("shows rotate to the holder of the credential rule", () => {
    harness.hold([CREDENTIAL]);
    const { queryByLabelText } = renderSection();
    expect(queryByLabelText("Rotate webhook secret")).not.toBeNull();
  });
});
