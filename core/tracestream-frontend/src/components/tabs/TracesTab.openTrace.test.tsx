import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import {
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  TestGlobalScope,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { tracestreamAccess } from "@checkstack/tracestream-common";
import { TracestreamApi } from "../../api";
import { TracesTab } from "./TracesTab";

afterEach(() => cleanup());

const api = () =>
  mockApi(TracestreamApi, {
    searchTraces: async () => ({ traces: [], nextCursor: null }),
    listServices: async () => ({ services: [] }),
    listOperations: async () => ({ operations: [] }),
  });

/** Stands in for the page: the URL (`?trace=`) is the only state. */
const Harness = () => {
  const [url, setUrl] = useState<string | null>("abc");
  return (
    <>
      <button type="button" onClick={() => setUrl(null)}>
        browser back
      </button>
      <button type="button" onClick={() => setUrl("abc")}>
        browser forward
      </button>
      <TestGlobalScope>
        <TracesTab streamId="s1" openTraceId={url} onOpenTraceChange={setUrl} />
      </TestGlobalScope>
    </>
  );
};

describe("TracesTab open trace", () => {
  it("is derived from the openTraceId prop (the URL), so Back closes it and Forward reopens it", async () => {
    const view = await renderPlugin({
      ui: <Harness />,
      as: userPersona({ rules: [tracestreamAccess.read.qualifiedId] }),
      apis: [api()],
    });
    // A trace is open: the search form is not on screen.
    expect(view.queryByLabelText("Find a trace by its ID")).toBeNull();
    // Browser Back: the URL no longer has ?trace= and the list is back.
    fireEvent.click(view.getByText("browser back"));
    expect(await view.findByLabelText("Find a trace by its ID")).toBeTruthy();
    // Browser Forward: the trace is open again.
    fireEvent.click(view.getByText("browser forward"));
    expect(view.queryByLabelText("Find a trace by its ID")).toBeNull();
  });
});
