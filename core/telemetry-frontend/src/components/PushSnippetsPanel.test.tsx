import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { ToastProvider } from "@checkstack/ui";
import { PushSnippetsPanel } from "./PushSnippetsPanel";

afterEach(() => cleanup());

const panel = ({ isNew }: { isNew: boolean }) =>
  render(
    <ToastProvider>
      <PushSnippetsPanel
        endpoints={[{ path: "/api/logstream/v1/logs", label: "OTLP logs", kind: "otlp" }]}
        signals={["logs"]}
        isNew={isNew}
      />
    </ToastProvider>,
  );

describe("PushSnippetsPanel", () => {
  it("says when a new source gets its token, and not what to do about a lost one", () => {
    const view = panel({ isNew: true });
    expect(view.getByText(/You get it once the source is created/)).toBeTruthy();
    expect(view.queryByText(/If you lost it/)).toBeNull();
  });

  it("says how to replace the token of an existing source", () => {
    expect(panel({ isNew: false }).getByText(/If you lost it/)).toBeTruthy();
  });
});
