import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { Route, Routes, useLocation } from "react-router";
import { fireEvent } from "@testing-library/react";
import {
  mockApi,
  renderPlugin,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  TelemetryApi,
  telemetryAccess,
  type SourceTypeDescriptor,
  type TelemetrySource,
} from "@checkstack/telemetry-common";
import { StreamSourcesSection } from "./StreamSourcesSection";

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
} satisfies SourceTypeDescriptor;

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
  satelliteId: null,
} satisfies TelemetrySource;

/** The section as a persona holding exactly `rules`, with the source loaded. */
async function renderSection({ rules }: { rules: string[] }) {
  const view = await renderPlugin({
    ui: <StreamSourcesSection signal="metrics" streamId="stream-1" />,
    as: userPersona({ rules }),
    apis: [
      mockApi(TelemetryApi, {
        listSourceTypes: async () => ({ sourceTypes: [descriptor] }),
        listSources: async () => ({ sources: [source] }),
      }),
    ],
  });
  await view.findByText("Prod poller");
  return {
    ...view,
    /** "Replace webhook secret" in the "..." menu, if it is offered. */
    replaceItem: () => {
      const menu = view.queryByLabelText("More actions for Prod poller");
      if (menu) fireEvent.click(menu);
      return view.queryByRole("menuitem", { name: "Replace webhook secret" });
    },
  };
}

describe("StreamSourcesSection: no false all-clear", () => {
  const READ = ruleId(telemetryAccess.read);

  it("shows the error, not 'No sources', when the sources read fails", async () => {
    const view = await renderPlugin({
      ui: <StreamSourcesSection signal="metrics" streamId="stream-1" />,
      as: userPersona({ rules: [READ] }),
      apis: [
        mockApi(TelemetryApi, {
          listSourceTypes: async () => ({ sourceTypes: [descriptor] }),
          listSources: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Could not load the sources.")).toBeTruthy();
    expect(view.queryByText(/^No sources/)).toBeNull();
  });

  it("words an empty ready result for what the caller can see", async () => {
    const view = await renderPlugin({
      ui: <StreamSourcesSection signal="metrics" streamId="stream-1" />,
      as: userPersona({ rules: [READ] }),
      apis: [
        mockApi(TelemetryApi, {
          listSourceTypes: async () => ({ sourceTypes: [descriptor] }),
          listSources: async () => ({ sources: [] }),
        }),
      ],
    });
    expect(await view.findByText("No sources yet")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller without the read rule", async () => {
    const view = await renderPlugin({
      ui: <StreamSourcesSection signal="metrics" streamId="stream-1" />,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(TelemetryApi, {
          listSourceTypes: async () => ({ sourceTypes: [descriptor] }),
          listSources: async () => ({ sources: [source] }),
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.calls).toEqual([]);
    expect(view.container.textContent).toBe("");
  });
});

describe("StreamSourcesSection: test and replace controls", () => {
  it("shows neither test nor replace to a reader", async () => {
    const { queryByText, queryByLabelText, replaceItem } = await renderSection({
      rules: ["telemetry.source.read"],
    });
    expect(queryByText("Test connection")).toBeNull();
    expect(replaceItem()).toBeNull();
    expect(queryByLabelText(/^Edit /)).toBeNull();
  });

  it("lets an operator test the connection without editing or replacing the secret", async () => {
    const { queryByText, queryByLabelText, replaceItem } = await renderSection({
      rules: [OPERATE],
    });
    expect(queryByText("Test connection")).not.toBeNull();
    expect(queryByLabelText(/^Edit /)).toBeNull();
    expect(replaceItem()).toBeNull();
  });

  it("does not let a source manager replace a secret without the admin rule", async () => {
    const { queryByText, queryByLabelText, replaceItem } = await renderSection({
      rules: [MANAGE],
    });
    expect(queryByLabelText(/^Edit /)).not.toBeNull();
    expect(queryByText("Test connection")).not.toBeNull();
    expect(replaceItem()).toBeNull();
  });

  it("offers to replace the secret to the holder of the credential rule", async () => {
    // The source types list is type-scoped (read rule or a grant of the type),
    // so the credential admin also reads sources, as every real role does.
    const { replaceItem } = await renderSection({
      rules: [ruleId(telemetryAccess.read), CREDENTIAL],
    });
    expect(replaceItem()).not.toBeNull();
  });
});

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

describe("StreamSourcesSection: add and edit open the source editor page", () => {
  const section = (
    <Routes>
      <Route path="/" element={<StreamSourcesSection signal="metrics" streamId="stream-1" />} />
      <Route path="*" element={<WhereAmI />} />
    </Routes>
  );
  const apis = [
    mockApi(TelemetryApi, {
      listSourceTypes: async () => ({ sourceTypes: [descriptor] }),
      listSources: async () => ({ sources: [source] }),
    }),
  ];

  it("presets this stream's binding and returns here", async () => {
    const view = await renderPlugin({ ui: section, as: userPersona({ rules: [MANAGE] }), apis });
    fireEvent.click(await view.findByRole("button", { name: /New source/ }));
    await waitFor(() =>
      expect(view.getByTestId("location").textContent).toBe(
        "/settings/telemetry/source/new?signal=metrics&stream=stream-1&returnTo=%2F",
      ),
    );
  });

  it("opens a row's edit page and returns here", async () => {
    const view = await renderPlugin({ ui: section, as: userPersona({ rules: [MANAGE] }), apis });
    fireEvent.click(await view.findByLabelText("Edit Prod poller"));
    await waitFor(() =>
      expect(view.getByTestId("location").textContent).toBe(
        "/settings/telemetry/source/src-1?returnTo=%2F",
      ),
    );
  });
});
