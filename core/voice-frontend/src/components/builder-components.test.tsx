import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { AssistantSettings, ScriptLine } from "@checkstack/voice-common";
import { adminPersona, renderPlugin } from "@checkstack/test-utils-frontend";
import { AssistantPreviewView } from "./AssistantPreview";
import { ListenAssistantControlsView } from "./ListenAssistantControls";
import { AssistantView } from "./AssistantSection";
import { LocalizedTextField } from "./LocalizedTextField";
import { ScriptPreview } from "./ScriptPreview";

afterEach(cleanup);

describe("LocalizedTextField", () => {
  it("inserts a variable chip into the text of the active language", () => {
    const changes: Array<Record<string, string>> = [];
    const { getByRole } = render(
      <LocalizedTextField
        id="t"
        label="Prompt"
        value={{ en: "On " }}
        locale="en"
        onChange={(next) => changes.push(next)}
      />,
    );
    fireEvent.click(getByRole("button", { name: "system name" }));
    expect(changes[0]).toEqual({ en: "On {{system.name}}" });
  });

  it("shows the English text as the placeholder of another language", () => {
    const { getByLabelText } = render(
      <LocalizedTextField
        id="t"
        label="Prompt"
        value={{ en: "Hello" }}
        locale="de"
        onChange={() => {}}
      />,
    );
    expect((getByLabelText("Prompt") as HTMLTextAreaElement).placeholder).toBe(
      "English: Hello",
    );
  });
});

describe("ScriptPreview", () => {
  // What the backend's `previewFlow` returns for the default flow: one line per node with its own verb.
  const lines: ScriptLine[] = [
    {
      stepId: "alert",
      kind: "Asks",
      text: "Checkstack alert: High error rate on Checkout API. Press 1 to acknowledge.",
      outputs: [
        { port: "1", label: "Press 1", goesTo: "goes to acknowledge" },
        { port: "no-answer", label: "No answer", goesTo: "goes to alert" },
      ],
    },
    {
      stepId: "acknowledge",
      kind: "Ends the call",
      text: 'Acknowledges the page and says "Acknowledged."',
      outputs: [{ port: "done", label: "Then", goesTo: "hangs up" }],
    },
  ];

  it("renders the whole call in flow order with where each output goes", () => {
    const { getByLabelText, getAllByText, getByText } = render(
      <ScriptPreview lines={lines} />,
    );
    expect(getByLabelText("Call script")).toBeTruthy();
    expect(getAllByText(/to acknowledge/).length).toBeGreaterThan(0);
    expect(getByText("Press 1")).toBeTruthy();
    expect(getAllByText(/goes to acknowledge/).length).toBe(1);
    expect(getByText("Ends the call:")).toBeTruthy();
  });

  it("shows the verb a node type chose, so a plugin's node reads like a built-in one", () => {
    const { getByText } = render(
      <ScriptPreview
        lines={[{ stepId: "menu", kind: "Offers", text: "Say a number" }]}
      />,
    );
    expect(getByText("Offers:")).toBeTruthy();
  });

  it("marks the fallback of an assistant-written node", () => {
    const { getByText } = render(
      <ScriptPreview
        lines={[
          { stepId: "s", kind: "Says", text: "Fallback.", fallback: true },
        ]}
      />,
    );
    expect(
      getByText(/fallback text; the assistant writes this one/),
    ).toBeTruthy();
  });
});

describe("AssistantPreviewView", () => {
  const problems = [
    {
      id: "p1",
      title: "Checkout errors",
      severity: "critical" as const,
      state: "open" as const,
    },
  ];
  const base = {
    problems,
    loading: false,
    selectedId: "p1",
    onSelect: () => {},
    onPreview: () => {},
    pending: false,
    result: undefined,
    ready: true,
    notReadyReason: undefined,
  };

  it("offers a recent problem and previews it on click", () => {
    let previewed = 0;
    const { getByRole } = render(
      <AssistantPreviewView {...base} onPreview={() => previewed++} />,
    );
    fireEvent.click(getByRole("button", { name: /Preview text/ }));
    expect(previewed).toBe(1);
  });

  it("shows the composed text as written by the assistant", () => {
    const { getByText, queryByText } = render(
      <AssistantPreviewView
        {...base}
        result={{
          text: "Checkout errors are at twelve percent.",
          usedFallback: false,
        }}
      />,
    );
    expect(getByText("Checkout errors are at twelve percent.")).toBeTruthy();
    expect(getByText("Assistant text")).toBeTruthy();
    expect(queryByText("Fallback text")).toBeNull();
  });

  it("marks the fallback text and says why it was used", () => {
    const { getByText } = render(
      <AssistantPreviewView
        {...base}
        result={{
          text: "A problem was detected.",
          usedFallback: true,
          reason:
            "No AI connection is configured, so calls speak the fallback text.",
        }}
      />,
    );
    expect(getByText("Fallback text")).toBeTruthy();
    expect(getByText("This is what a call would say now.")).toBeTruthy();
    expect(getByText(/No AI connection is configured/)).toBeTruthy();
  });

  it("explains an empty list instead of showing an empty picker, and blocks the preview until the texts are written", () => {
    const empty = render(<AssistantPreviewView {...base} problems={[]} />);
    expect(empty.getByText(/no recent problems you can read/)).toBeTruthy();
    cleanup();
    const notReady = render(
      <AssistantPreviewView
        {...base}
        ready={false}
        notReadyReason="Write the instruction and the fallback text first."
      />,
    );
    expect(
      (
        notReady.getByRole("button", {
          name: /Preview text/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      notReady.getByText("Write the instruction and the fallback text first."),
    ).toBeTruthy();
  });
});

describe("ListenAssistantControlsView", () => {
  it("toggles the assistant mode and explains what the assistant may do", () => {
    const modes: string[] = [];
    const { getByRole, getByText } = render(
      <ListenAssistantControlsView
        idPrefix="t"
        mode="keywords"
        onModeChange={(m) => modes.push(m)}
        speech={undefined}
      />,
    );
    expect(getByText(/cannot change anything/)).toBeTruthy();
    fireEvent.click(
      getByRole("switch", {
        name: /Let the assistant understand other answers/,
      }),
    );
    expect(modes).toEqual(["assistant"]);
  });

  it("warns that spoken answers are off, with a link to each page that changes it", async () => {
    const { getByText, getByRole } = await renderPlugin({
      ui: (
        <ListenAssistantControlsView
          idPrefix="t"
          mode="assistant"
          onModeChange={() => {}}
          speech={{
            recognition: {
              available: false,
              reason: "The speech model is not installed.",
            },
            assistant: { available: false },
          }}
        />
      ),
      as: adminPersona(),
    });
    expect(getByText("Spoken answers are not enabled yet")).toBeTruthy();
    expect(getByText("No AI connection")).toBeTruthy();
    const href = (name: string) =>
      getByRole("link", { name }).getAttribute("href");
    expect(href("Voices")).toBe("/settings/voice/speech");
    expect(href("Integrations")).toBe("/settings/integrations");
    expect(href("Assistant")).toBe("/settings/voice/assistant");
  });
});

describe("AssistantView", () => {
  const settings = (
    overrides: Partial<AssistantSettings> = {},
  ): AssistantSettings => ({
    engineInstalled: true,
    connectionId: null,
    connections: [{ id: "c1", label: "Support model" }],
    available: false,
    reason: "No connection is chosen, so calls speak their fixed texts.",
    ...overrides,
  });

  it("says no connection is chosen and why the assistant is off", () => {
    const { getByText } = render(
      <AssistantView
        settings={settings()}
        onChange={() => {}}
        saving={false}
        canChange
      />,
    );
    expect(getByText("AI wording is off")).toBeTruthy();
    expect(getByText(/No connection is chosen/)).toBeTruthy();
  });

  it("links to the page where an AI connection is added when none exists", async () => {
    const { findByRole } = await renderPlugin({
      ui: (
        <AssistantView
          settings={settings({
            connections: [],
            reason: "No AI connection exists yet.",
          })}
          onChange={() => {}}
          saving={false}
          canChange
        />
      ),
      persona: adminPersona,
    });
    const link = await findByRole("link", { name: "Integrations" });
    expect(link.getAttribute("href")).toContain("/settings/integrations");
  });

  it("shows the assistant on for a usable connection", () => {
    const { getByText } = render(
      <AssistantView
        settings={settings({
          connectionId: "c1",
          available: true,
          reason: undefined,
        })}
        onChange={() => {}}
        saving={false}
        canChange
      />,
    );
    expect(getByText("AI wording is on")).toBeTruthy();
  });

  it("explains a missing AI plugin instead of offering a picker", () => {
    const { getByText, queryByText } = render(
      <AssistantView
        settings={settings({
          engineInstalled: false,
          connections: [],
          reason:
            "The AI plugin is not installed, so calls speak their fixed texts.",
        })}
        onChange={() => {}}
        saving={false}
        canChange
      />,
    );
    expect(getByText(/AI plugin is not installed/)).toBeTruthy();
    expect(queryByText("AI connection for calls")).toBeNull();
  });
});
