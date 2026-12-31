import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { act, fireEvent } from "@testing-library/react";
import {
  cleanup,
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
import { SourceCreatePage, SourceEditPage } from "./SourceEditorPage";

afterEach(() => cleanup());

const ruleId = (rule: { pluginId: string; id: string }) => `${rule.pluginId}.${rule.id}`;

const poller = {
  id: "demo.poller",
  ownerPluginId: "demo",
  displayName: "Poller",
  description: "Polls an endpoint",
  signals: ["metrics"],
  modes: ["pull"],
  configSchema: { type: "object", properties: {} },
  supportsSatellite: false,
  pull: { defaultIntervalSeconds: 60, minIntervalSeconds: 10 },
} satisfies SourceTypeDescriptor;

const hook = {
  ...poller,
  id: "demo.hook",
  displayName: "Hook",
  modes: ["webhook"],
  pull: undefined,
} satisfies SourceTypeDescriptor;

const source = {
  id: "src-1",
  sourceTypeId: "demo.poller",
  name: "Prod poller",
  description: null,
  config: {},
  storedSecretFields: [],
  bindings: [{ signal: "metrics", streamId: "stream-1" }],
  bindingStreamNames: { metrics: "Prod metrics" },
  enabled: true,
  intervalSeconds: null,
  createdAt: new Date("2026-07-01T00:00:00Z"),
  updatedAt: new Date("2026-07-01T00:00:00Z"),
  lastRunAt: null,
  lastError: null,
  consecutiveFailures: 0,
  satelliteId: null,
} satisfies TelemetrySource;

/** Shows where the editor navigated to after a save or cancel. */
function WhereAmI() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

/** Mount the editor at `path` (with its query) inside a router. */
function at(path: string) {
  return (
    <Routes>
      <Route path="/" element={<Navigate replace to={path} />} />
      <Route path="/settings/telemetry/source/new" element={<SourceCreatePage />} />
      <Route path="/settings/telemetry/source/:sourceId" element={<SourceEditPage />} />
      <Route path="*" element={<WhereAmI />} />
    </Routes>
  );
}

const telemetry = (over: Parameters<typeof mockApi<typeof TelemetryApi>>[1] = {}) =>
  mockApi(TelemetryApi, {
    listSourceTypes: async () => ({ sourceTypes: [poller, hook] }),
    listBindableStreams: async () => ({ streams: [{ id: "stream-1", name: "Prod metrics" }] }),
    getSource: async () => source,
    ...over,
  });

type View = Awaited<ReturnType<typeof renderPlugin>>;

/** The Name input (the Name section shares its accessible name). */
function nameInput(view: View): HTMLInputElement {
  const input = view.container.querySelector<HTMLInputElement>("#source-name");
  if (!input) throw new Error("no name input");
  return input;
}
async function findNameInput(view: View): Promise<HTMLInputElement> {
  let input: HTMLInputElement | undefined;
  await waitFor(() => {
    input = nameInput(view);
  });
  if (!input) throw new Error("no name input");
  return input;
}

/** Type into a controlled input (happy-dom needs focus first and a keyup). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const createdOf = (input: { name: string }) => ({ ...source, id: "src-new", name: input.name });

describe("SourceEditorPage: create", () => {
  it("renders the type catalog first and jumps to the blocker instead of saving", async () => {
    const view = await renderPlugin({ ui: at("/settings/telemetry/source/new"), apis: [telemetry()] });
    expect(await view.findByText("New source")).toBeTruthy();
    expect(view.getByText("Poller")).toBeTruthy();
    expect(view.getByText("Hook")).toBeTruthy();

    // The save button waits for a type and says why instead of failing on click.
    expect(await view.findByText("Choose a source type first.")).toBeTruthy();
    expect(view.calls.some((call) => call.procedure === "createSource")).toBe(false);
  });

  it("creates a preset source and returns to the stream it came from", async () => {
    let created: unknown;
    const view = await renderPlugin({
      ui: at(
        "/settings/telemetry/source/new?type=demo.poller&signal=metrics&stream=stream-1&returnTo=%2Fmetric-streams%2Fstream-1",
      ),
      apis: [
        telemetry({
          createSource: async (input) => {
            created = input;
            return createdOf(input);
          },
        }),
      ],
    });
    expect(await view.findByRole("heading", { name: "New source" })).toBeTruthy();
    expect(view.container.textContent).not.toContain("Poller source");
    // The stream preset narrows the catalog to the stream's signal.
    expect(
      view.calls.find((call) => call.procedure === "listSourceTypes")?.input,
    ).toEqual({ signal: "metrics" });

    typeInto(nameInput(view), "edge scraper");
    fireEvent.click(view.getByRole("button", { name: /Create source/ }));

    await waitFor(() => expect(view.getByTestId("location").textContent).toBe("/metric-streams/stream-1"));
    expect(created).toMatchObject({
      sourceTypeId: "demo.poller",
      name: "edge scraper",
      bindings: [{ signal: "metrics", streamId: "stream-1" }],
    });
  });

  it("reveals a webhook secret once in place after creating", async () => {
    const view = await renderPlugin({
      ui: at("/settings/telemetry/source/new?type=demo.hook&signal=metrics&stream=stream-1"),
      apis: [
        telemetry({
          createSource: async (input) => ({
            ...createdOf(input),
            webhook: { path: "/api/telemetry/webhook/src-new", secret: "whsec_123" },
          }),
        }),
      ],
    });
    typeInto(await findNameInput(view), "vendor");
    fireEvent.click(view.getByRole("button", { name: /Create source/ }));
    expect(await view.findByText("Copy your webhook secret now")).toBeTruthy();
    expect(view.getByText("whsec_123")).toBeTruthy();
    expect(view.queryByTestId("location")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "I have saved it" }));
    await waitFor(() => expect(view.getByTestId("location").textContent).toBe("/settings/telemetry"));
  });

  it("marks nothing as wrong before the first try to save (DEF-18)", async () => {
    const view = await renderPlugin({
      ui: at("/settings/telemetry/source/new?type=demo.poller"),
      apis: [telemetry()],
    });
    await findNameInput(view);
    expect(view.container.textContent).not.toMatch(/to fix/i);
    expect(view.queryByText("Choose at least one stream.")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /Create source/ }));
    expect((await view.findAllByText(/to fix/i)).length).toBeGreaterThan(0);
    expect(view.getAllByText("Choose at least one stream.").length).toBeGreaterThan(0);
    expect(view.calls.some((call) => call.procedure === "createSource")).toBe(false);
  });

  it("is denied to a caller who cannot create sources", async () => {
    const view = await renderPlugin({
      ui: at("/settings/telemetry/source/new"),
      as: userPersona({ rules: [ruleId(telemetryAccess.read)] }),
      apis: [telemetry()],
    });
    await waitFor(() => expect(view.queryByRole("button", { name: /Create source/ })).toBeNull());
    expect(await view.findByText("Access denied")).toBeTruthy();
  });
});

describe("SourceEditorPage: edit", () => {
  it("seeds the draft from the source and saves the change", async () => {
    let updated: unknown;
    const view = await renderPlugin({
      ui: at("/settings/telemetry/source/src-1"),
      apis: [
        telemetry({
          updateSource: async (input) => {
            updated = input;
            return { ...source, name: input.body.name ?? source.name };
          },
        }),
      ],
    });
    const name = await findNameInput(view);
    expect(name.value).toBe("Prod poller");
    // No type picker: a source keeps its type.
    expect(view.queryByText("Source type")).toBeNull();
    expect(view.getByRole("button", { name: "No changes" })).toBeTruthy();

    typeInto(name, "Prod poller 2");
    fireEvent.click(view.getByRole("button", { name: /Save changes/ }));
    await waitFor(() => expect(view.getByTestId("location").textContent).toBe("/settings/telemetry"));
    expect(updated).toMatchObject({
      id: "src-1",
      body: { name: "Prod poller 2", bindings: [{ signal: "metrics", streamId: "stream-1" }] },
    });
  });

  it("jumps to a cleared name instead of saving", async () => {
    const view = await renderPlugin({ ui: at("/settings/telemetry/source/src-1"), apis: [telemetry()] });
    typeInto(await findNameInput(view), " ");
    fireEvent.click(view.getByRole("button", { name: /Save changes/ }));
    expect(await view.findByRole("button", { name: "Enter a name" })).toBeTruthy();
    expect(view.calls.some((call) => call.procedure === "updateSource")).toBe(false);
  });

  it("shows the error, not an empty form, when the source fails to load", async () => {
    const view = await renderPlugin({
      ui: at("/settings/telemetry/source/src-1"),
      apis: [
        telemetry({
          getSource: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Could not load the source.")).toBeTruthy();
    expect(view.container.querySelector("#source-name")).toBeNull();
  });
});
