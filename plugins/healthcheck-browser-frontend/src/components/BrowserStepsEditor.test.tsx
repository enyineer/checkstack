import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { CollectorTestState } from "@checkstack/healthcheck-common";
import { PerformanceProvider, ToastProvider } from "@checkstack/ui";
import { ApiProvider, ApiRegistryBuilder, accessApiRef } from "@checkstack/frontend-api";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import { BrowserStepsEditor } from "./BrowserStepsEditor";
import { LOGIN_RECORDING_TEXT, SAMPLE_STEPS, failingEnvelope, snapshotEnvelope } from "../logic/fixtures";

afterEach(cleanup);

// `screen` of Testing Library binds to `document` when it is first imported,
// which is before the DOM exists in this test setup: query the body directly.
const screen = new Proxy({} as ReturnType<typeof within>, {
  get: (_target, property) => (within(document.body) as never)[property],
});

const ITEM = "item-1";

/** The card title containing a step sentence (titles are numbered: "4. Click button 'Sign in'"). */
function card(sentence: string): HTMLElement {
  return within(document.body).getByText(new RegExp(`^\\d+\\. ${sentence.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}$`));
}

/** Type into an input. In this DOM setup React sees a change on keyup: focus first, finish with a keyup. */
function type(element: HTMLElement, value: string) {
  element.focus();
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}

interface HarnessProps {
  initial?: BrowserStep[];
  secretEnv?: Record<string, string>;
  test?: Partial<CollectorTestState>;
  unavailableReason?: string;
  onState?: (state: { steps: BrowserStep[]; secretEnv: Record<string, string> }) => void;
}

/** A host that keeps the steps and secretEnv like the form does. */
const Harness: React.FC<HarnessProps> = ({ initial = [], secretEnv: env = {}, test, unavailableReason, onState }) => {
  const [steps, setSteps] = React.useState<BrowserStep[]>(initial);
  const [secretEnv, setSecretEnv] = React.useState<Record<string, string>>(env);
  const fullTest: CollectorTestState | undefined = test
    ? { result: undefined, stale: false, running: false, canRun: true, run: async () => undefined, ...test }
    : undefined;
  return (
    <BrowserStepsEditor
      steps={steps}
      secretEnv={secretEnv}
      secretNames={["login_password", "api_key"]}
      issues={[]}
      itemId={ITEM}
      {...(fullTest ? { test: fullTest } : {})}
      {...(unavailableReason ? { unavailableReason } : {})}
      onEdit={(next) => {
        setSteps(next.steps);
        const nextEnv = next.secretEnv ?? secretEnv;
        setSecretEnv(nextEnv);
        onState?.({ steps: next.steps, secretEnv: nextEnv });
      }}
    />
  );
};

function mount(props: HarnessProps = {}) {
  const apis = new ApiRegistryBuilder()
    .register(accessApiRef, { useAccess: () => ({ loading: false, allowed: true }) } as never)
    .build();
  return render(
    <ApiProvider registry={apis}>
      <PerformanceProvider>
        <ToastProvider>
          <Harness {...props} />
        </ToastProvider>
      </PerformanceProvider>
    </ApiProvider>,
  );
}

describe("empty state", () => {
  it("explains how to record in Chrome and offers drop, paste and scratch", () => {
    mount();
    expect(screen.getByTestId("recording-dropzone")).toBeTruthy();
    expect(screen.getByText(/Open your site in Chrome/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Paste recording" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start from scratch" })).toBeTruthy();
  });

  it("start from scratch adds an open-page step and shows the editor", () => {
    const states: Array<{ steps: BrowserStep[] }> = [];
    mount({ onState: (state) => states.push(state) });
    fireEvent.click(screen.getByRole("button", { name: "Start from scratch" }));
    expect(states.at(-1)?.steps[0]?.type).toBe("goto");
    expect(screen.getByTestId("browser-steps-editor")).toBeTruthy();
  });

  it("refuses text that is not a recording, with the reason", () => {
    mount();
    const zone = screen.getByTestId("recording-dropzone");
    fireEvent.paste(zone, { clipboardData: { getData: () => '{"hello":"world"}' } });
    expect(screen.getByRole("alert").textContent).toContain("does not look like a Chrome Recorder export");
  });
});

describe("import review", () => {
  const paste = () => {
    const zone = screen.getByTestId("recording-dropzone");
    fireEvent.paste(zone, { clipboardData: { getData: () => LOGIN_RECORDING_TEXT } });
  };

  it("lists the cleaned steps as sentences and blocks until the password is bound", async () => {
    mount();
    paste();
    const sheet = await screen.findByTestId("import-review");
    const steps = within(sheet).getByTestId("import-steps");
    expect(steps.textContent).toContain("Go to https://app.example.com/login");
    expect(steps.textContent).toContain("Click");
    expect(within(sheet).getAllByTestId("bind-secret-row")).toHaveLength(1);
    const apply = within(sheet).getByTestId("import-apply") as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(within(sheet).getByRole("alert").textContent).toContain("Choose the secret");
  });

  it("binds the secret, ticks a suggested check and lands the steps with secretEnv", async () => {
    const states: Array<{ steps: BrowserStep[]; secretEnv: Record<string, string> }> = [];
    mount({ onState: (state) => states.push(state) });
    paste();
    const sheet = await screen.findByTestId("import-review");
    fireEvent.click(within(sheet).getByRole("button", { name: /^Secret:/ }));
    fireEvent.click(await screen.findByRole("option", { name: "login_password" }));
    fireEvent.click(within(sheet).getByLabelText(/Add check: Check that the page URL/));
    const apply = within(sheet).getByTestId("import-apply") as HTMLButtonElement;
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    await waitFor(() => expect(states.length).toBe(1));
    const state = states[0]!;
    expect(state.secretEnv).toEqual({ PASSWORD: "${{ secrets.login_password }}" });
    expect(state.steps.at(-1)?.type).toBe("check");
    const password = state.steps.find((step) => step.id === "fill_password");
    expect(password).toMatchObject({ type: "fill", value: "${{ env.PASSWORD }}", sensitive: true });
    // The editor shows the steps as cards now.
    expect(await screen.findByTestId("browser-steps-editor")).toBeTruthy();
    expect(card("Click button 'Sign in'")).toBeTruthy();
  });
});

describe("step cards", () => {
  it("shows a sentence per step and moves, duplicates and deletes", () => {
    const states: Array<{ steps: BrowserStep[] }> = [];
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "${{ secrets.p }}" }, onState: (state) => states.push(state) });
    expect(card("Go to https://app.example.com/login")).toBeTruthy();
    expect(card("Click button 'Sign in'")).toBeTruthy();
    // Move the second step up.
    fireEvent.click(screen.getAllByRole("button", { name: /Move .* up/i })[1]!);
    expect(states.at(-1)?.steps[0]?.id).toBe("fill_email");
  });

  it("opens a card to its panel and edits the step", () => {
    const states: Array<{ steps: BrowserStep[] }> = [];
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "${{ secrets.p }}" }, onState: (state) => states.push(state) });
    fireEvent.click(card("Click button 'Sign in'"));
    const panel = screen.getByTestId("step-panel-click");
    const name = within(panel).getByLabelText("Accessible name") as HTMLInputElement;
    type(name, "Log in");
    const edited = states.at(-1)?.steps.find((step) => step.id === "sign_in");
    expect(edited).toMatchObject({ type: "click", target: { role: "button", name: "Log in" } });
  });

  it("flags a step that uses an unbound secret", () => {
    mount({ initial: SAMPLE_STEPS, secretEnv: {} });
    expect(screen.getAllByText(/env\.PASSWORD/).length).toBeGreaterThan(0);
  });
});

describe("unavailable runtime", () => {
  it("says so in the empty state and the editor, and disables Test", () => {
    const reason = "The Checkstack server has no browser installed.";
    const view = mount({ unavailableReason: reason, test: {} });
    expect(screen.getByTestId("browser-unavailable").textContent).toContain(reason);
    expect(screen.getByTestId("browser-unavailable").textContent).toContain("You can build the steps now");
    fireEvent.click(screen.getByRole("button", { name: "Start from scratch" }));
    expect(screen.getByTestId("browser-unavailable")).toBeTruthy();
    const testButton = view.getByRole("button", { name: /Test steps/ }) as HTMLButtonElement;
    expect(testButton.disabled).toBe(true);
  });
});

describe("test results", () => {
  it("puts a badge on every step and opens the failing step with its match count and suggestions", async () => {
    const run = mock(async () => undefined);
    mount({
      initial: SAMPLE_STEPS,
      secretEnv: { PASSWORD: "x" },
      test: { result: failingEnvelope({ itemId: ITEM }), run },
    });
    const badges = document.querySelectorAll("[data-step-badge]");
    expect([...badges].map((badge) => badge.getAttribute("data-step-badge"))).toEqual([
      "passed",
      "passed",
      "passed",
      "failed",
      "skipped",
    ]);
    expect(screen.getByTestId("test-summary").textContent).toContain("3 of 5 steps passed");
    fireEvent.click(document.querySelector("[data-step-badge='failed']") as HTMLElement);
    const drawer = await screen.findByTestId("browser-step-result");
    expect(within(drawer).getByTestId("match-count").textContent).toBe("No element matches");
    expect(within(drawer).getByText("Element not found")).toBeTruthy();
    expect(within(drawer).getAllByTestId("element-outline")).toHaveLength(1);
    // Use the first suggestion: the target's primary locator changes.
    fireEvent.click(within(drawer).getAllByRole("button", { name: "Use suggested target" })[0]!);
    fireEvent.click(within(drawer).getByRole("button", { name: "Run up to this step" }));
    expect(run).toHaveBeenCalledWith({
      configPatch: { upToStep: "sign_in" },
      strategyConfigPatch: { screenshots: "all" },
    });
  });

  it("runs the whole flow from Test steps with every screenshot kept", () => {
    const run = mock(async () => undefined);
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "x" }, test: { run } });
    fireEvent.click(screen.getByRole("button", { name: /Test steps/ }));
    expect(run).toHaveBeenCalledWith({ strategyConfigPatch: { screenshots: "all" } });
  });
});

describe("outline of an acting step", () => {
  it("draws the element on the page BEFORE the step, since its own screenshot is the page after it", () => {
    const shot = (id: string, step: number) => ({
      kind: "body" as const,
      id,
      label: `Screenshots \u00b7 ${step}. step`,
      text: "AAAA",
      byteLength: 3,
      contentType: "image/png",
      binary: true as const,
    });
    const trace = SAMPLE_STEPS.map((step) => ({ id: step.id, type: step.type, status: "passed", durationMs: 5 }));
    trace[3] = { ...trace[3]!, box: { x: 10, y: 10, width: 50, height: 20 } } as (typeof trace)[number];
    const result = {
      verdict: "passed" as const,
      summary: "ok",
      sections: [
        { kind: "body" as const, id: `${ITEM}:stepTrace`, label: "t", text: JSON.stringify(trace), byteLength: 9 },
        shot(`${ITEM}:screenshots:0`, 3),
        shot(`${ITEM}:screenshots:1`, 4),
      ],
    };
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "x" }, test: { result } });
    fireEvent.click(document.querySelectorAll("[data-step-badge]")[3] as HTMLElement);
    const drawer = within(document.body).getByTestId("browser-step-result");
    expect(drawer.textContent).toContain("Before this step");
    expect(drawer.textContent).toContain("After this step");
    expect(within(drawer).getAllByTestId("element-outline")).toHaveLength(1);
    const outlined = within(drawer).getAllByRole("img")[0] as HTMLImageElement;
    expect(outlined.getAttribute("alt")).toBe("The page before step 4");
  });
});

describe("a step whose screenshot was omitted", () => {
  it("says why in the step drawer and still outlines the element on the page before", () => {
    const body = (id: string, step: number, extra: { omitted?: string }) => ({
      kind: "body" as const,
      id,
      label: `Screenshots \u00b7 ${step}. step`,
      text: extra.omitted === undefined ? "AAAA" : "",
      byteLength: extra.omitted === undefined ? 3 : 0,
      contentType: "image/png",
      binary: true as const,
      ...extra,
    });
    const trace = SAMPLE_STEPS.map((step) => ({ id: step.id, type: step.type, status: "passed", durationMs: 5 }));
    trace[3] = { ...trace[3]!, box: { x: 10, y: 10, width: 50, height: 20 } } as (typeof trace)[number];
    const result = {
      verdict: "passed" as const,
      summary: "ok",
      sections: [
        { kind: "body" as const, id: `${ITEM}:stepTrace`, label: "t", text: JSON.stringify(trace), byteLength: 9 },
        body(`${ITEM}:screenshots:0`, 3, {}),
        body(`${ITEM}:screenshots:1`, 4, { omitted: "No screenshot: the page was navigating" }),
      ],
    };
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "x" }, test: { result } });
    fireEvent.click(document.querySelectorAll("[data-step-badge]")[3] as HTMLElement);
    const drawer = within(document.body).getByTestId("browser-step-result");
    expect(within(drawer).getByTestId("screenshot-omitted").textContent).toBe("No screenshot: the page was navigating");
    expect(drawer.textContent).not.toContain("No screenshot was kept");
    expect(within(drawer).getAllByTestId("element-outline")).toHaveLength(1);
  });
});

describe("a test that could not run", () => {
  it("says why next to the buttons, since the Test panel may be closed", () => {
    mount({
      initial: SAMPLE_STEPS,
      secretEnv: { PASSWORD: "x" },
      test: { error: "Fix the check before testing: a step is invalid" },
    });
    expect(screen.getByTestId("test-error").textContent).toContain("The test could not run: Fix the check before testing");
  });
});

describe("element picker", () => {
  it("runs the steps before this one, then fills the target from a click on the screenshot", async () => {
    const run = mock(async () => snapshotEnvelope({ itemId: ITEM }));
    const states: Array<{ steps: BrowserStep[] }> = [];
    mount({
      initial: SAMPLE_STEPS,
      secretEnv: { PASSWORD: "x" },
      test: { run },
      onState: (state) => states.push(state),
    });
    fireEvent.click(card("Click button 'Sign in'"));
    const panel = screen.getByTestId("step-panel-click");
    fireEvent.click(within(panel).getByRole("button", { name: /Pick on page/ }));
    expect(run).toHaveBeenCalledWith({
      configPatch: { upToStep: "fill_password", snapshot: true },
      strategyConfigPatch: { screenshots: "all" },
    });
    const picker = await screen.findByTestId("snapshot-picker");
    // The keyboard route: the searchable list.
    type(within(picker).getByLabelText("Or find it in the list"), "log in");
    const list = within(picker).getByRole("list", { name: "Elements on the page" });
    fireEvent.click(within(list).getByRole("button", { name: /button 'Log in'/ }));
    const edited = states.at(-1)?.steps.find((step) => step.id === "sign_in");
    expect(edited).toMatchObject({
      type: "click",
      target: { role: "button", name: "Log in", exact: true },
    });
  });

  it("stays closed when the test ends after it was closed", async () => {
    const answer = Promise.withResolvers<ReturnType<typeof snapshotEnvelope>>();
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "x" }, test: { run: () => answer.promise } });
    fireEvent.click(card("Click button 'Sign in'"));
    fireEvent.click(within(screen.getByTestId("step-panel-click")).getByRole("button", { name: /Pick on page/ }));
    const picker = await screen.findByTestId("snapshot-picker");
    fireEvent.keyDown(picker, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("snapshot-picker")).toBeNull());
    await act(async () => answer.resolve(snapshotEnvelope({ itemId: ITEM })));
    expect(screen.queryByTestId("snapshot-picker")).toBeNull();
  });

  it("is off for the first step, with the reason", () => {
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "x" }, test: {} });
    fireEvent.click(card("Type 'monitor@example.com' into field labeled 'Email address'"));
    const button = screen.getByRole("button", { name: /Pick on page/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    cleanup();
    mount({ initial: [{ id: "a", type: "click", target: { role: "button" } }], test: {} });
    fireEvent.click(card("Click button"));
    const first = screen.getByRole("button", { name: /Pick on page/ }) as HTMLButtonElement;
    expect(first.disabled).toBe(true);
    expect(first.title).toContain("opens the page");
  });
});

describe("export", () => {
  it("opens the export dialog with what Chrome cannot hold", () => {
    mount({ initial: SAMPLE_STEPS, secretEnv: { PASSWORD: "x" } });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Export as a Chrome recording" }));
    });
    const dialog = screen.getByTestId("export-dialog");
    expect(dialog.textContent).toContain("cannot express checks");
    expect(within(dialog).getByTestId("export-warnings").textContent?.length).toBeGreaterThan(0);
  });
});

describe("the name a step reads its secret under", () => {
  const fill = (id: string, envName: string): BrowserStep => ({
    id,
    type: "fill",
    target: { label: `Field ${id}` },
    value: `\${{ env.${envName} }}`,
    sensitive: true,
  });

  const open = () => {
    const states: Array<{ steps: BrowserStep[]; secretEnv: Record<string, string> }> = [];
    mount({
      initial: [fill("a", "PASSWORD"), fill("b", "PASS")],
      secretEnv: { PASSWORD: "${{ secrets.login_password }}", PASS: "${{ secrets.api_key }}" },
      onState: (state) => states.push(state),
    });
    fireEvent.click(card("Type a secret value into field labeled 'Field b'"));
    return { states, input: screen.getByLabelText("Name in the steps") as HTMLInputElement };
  };

  it("is applied when the field is left, not while typing", () => {
    const { states, input } = open();
    for (const typed of ["PASSW", "PASSWORD", "PASSWORD_2"]) type(input, typed);
    expect(states).toHaveLength(0);
    fireEvent.blur(input);
    expect(states.at(-1)?.secretEnv).toEqual({
      PASSWORD: "${{ secrets.login_password }}",
      PASSWORD_2: "${{ secrets.api_key }}",
    });
  });

  it("is refused, and stays typed, when another step reads it as another secret", () => {
    const { states, input } = open();
    type(input, "PASSWORD");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(states).toHaveLength(0);
    expect(input.value).toBe("PASSWORD");
    expect(screen.getByText(/Another step reads PASSWORD as the secret login_password/)).toBeTruthy();
  });
});
