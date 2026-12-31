import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import {
  FieldHarness,
  failedTrace,
  flow,
  testState,
  type FormState,
} from "../stories/support/fixtures";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Type into a controlled field (Bun needs focus and a keyup, see storedSecretMarker.test.tsx). */
async function typeInto(el: HTMLElement, value: string): Promise<void> {
  await act(async () => {
    el.focus();
    fireEvent.focusIn(el);
    fireEvent.change(el, { target: { value } });
    fireEvent.keyUp(el);
  });
}

const card = (container: HTMLElement, title: string): HTMLElement => {
  const found = [...container.querySelectorAll<HTMLElement>("[data-action-id]")].find((el) =>
    el.textContent?.includes(title),
  );
  if (!found) throw new Error(`no card ${title}`);
  return found;
};

async function openPanel(container: HTMLElement, title: string): Promise<HTMLElement> {
  const header = [...card(container, title).querySelectorAll("button")].find(
    (button) => !("stepDragHandle" in button.dataset) && !("stepMove" in button.dataset),
  ) as HTMLButtonElement;
  await act(async () => header.click());
  await flush();
  return document.querySelector('[data-testid="step-panel"]') as HTMLElement;
}

describe("HttpStepsField: the list", () => {
  it("shows each step as GET /path with its name and position", () => {
    const { container } = render(<FieldHarness />);
    const cards = [...container.querySelectorAll("[data-action-id]")];
    expect(cards).toHaveLength(3);
    expect(cards[0]?.textContent).toContain("Log in");
    expect(cards[0]?.textContent).toContain("POST /login");
    expect(cards[0]?.textContent).toContain("Step 1");
    expect(cards[1]?.textContent).toContain("GET /api/me");
    expect(cards[2]?.textContent).toContain("POST /logout/${{ steps.who_am_i.user_id }}");
  });

  it("offers Move up and Move down on every viewport and reorders", async () => {
    const seen: FormState[] = [];
    const { container } = render(<FieldHarness onState={(state) => seen.push(state)} />);
    const second = card(container, "Who am I");
    const down = within(second).getByRole("button", { name: /move .* down/i });
    await act(async () => down.click());
    const steps = seen.at(-1)?.steps ?? [];
    expect(steps.map((step) => step.id)).toEqual(["log_in", "log_out", "who_am_i"]);
  });

  it("the empty state offers Blank request and Paste cURL, and adding opens the new step", async () => {
    const seen: FormState[] = [];
    const { getByRole, getByText, findByRole } = render(
      <FieldHarness initial={{ steps: [], secretEnv: undefined }} onState={(state) => seen.push(state)} />,
    );
    expect(getByText("This flow has no steps yet.")).toBeTruthy();
    await act(async () => getByRole("button", { name: /add the first step/i }).click());
    await flush();
    const option = await findByRole("option", { name: /blank request/i });
    expect(within(document.body).getByRole("option", { name: /paste curl/i })).toBeTruthy();
    await act(async () => option.click());
    await flush();
    expect(seen.at(-1)?.steps?.[0]).toMatchObject({ id: "new_request", name: "New request", method: "GET" });
    expect(document.querySelector('[data-testid="step-panel"]')).not.toBeNull();
  });
});

describe("HttpStepsField: the step panel", () => {
  it("opens with the Request, Extract and Assertions tabs", async () => {
    const { container } = render(<FieldHarness />);
    const panel = await openPanel(container, "Log in");
    expect(within(panel).getByRole("tab", { name: /request/i })).toBeTruthy();
    expect(within(panel).getByRole("tab", { name: /extract/i })).toBeTruthy();
    expect(within(panel).getByRole("tab", { name: /assertions/i })).toBeTruthy();
    expect((within(panel).getByLabelText("URL") as HTMLInputElement).value).toBe("https://api.example.com/login");
  });

  it("renaming the step renames its id and the references of the steps after it", async () => {
    const seen: FormState[] = [];
    const { container } = render(<FieldHarness onState={(state) => seen.push(state)} />);
    const panel = await openPanel(container, "Log in");
    await typeInto(within(panel).getByLabelText("Name"), "Sign in");
    const steps = seen.at(-1)?.steps ?? [];
    expect(steps[0]).toMatchObject({ name: "Sign in", id: "sign_in" });
    expect((steps[1] as { headers: Array<{ value: string }> }).headers[0]?.value).toBe(
      "Bearer ${{ steps.sign_in.token }}",
    );
  });

  it("pasting a curl command into the URL fills the request and shows the warnings", async () => {
    const seen: FormState[] = [];
    const { container } = render(<FieldHarness onState={(state) => seen.push(state)} />);
    const panel = await openPanel(container, "Log in");
    await typeInto(
      within(panel).getByLabelText("URL"),
      `curl -k -X PUT https://x.test/things -H 'Accept: text/plain' -d 'a=1'`,
    );
    const first = seen.at(-1)?.steps?.[0];
    expect(first).toMatchObject({ method: "PUT", url: "https://x.test/things", body: "a=1", id: "log_in" });
    expect(panel.textContent).toContain("Imported from cURL");
    expect(panel.textContent).toMatch(/-k|insecure|certificate/i);
  });

  it("an Extract row masks a token by default and the mask can be switched off", async () => {
    const seen: FormState[] = [];
    const { container } = render(<FieldHarness onState={(state) => seen.push(state)} />);
    const panel = await openPanel(container, "Log in");
    await act(async () => within(panel).getByRole("tab", { name: /extract/i }).click());
    const toggle = within(panel).getByRole("switch") as HTMLButtonElement;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle.click());
    expect((seen.at(-1)?.steps?.[0] as { extract: Array<{ sensitive?: boolean }> }).extract[0]?.sensitive).toBe(false);
  });

  it("the Assertions tab uses the health check editor's rule editor", async () => {
    const { container } = render(<FieldHarness />);
    const panel = await openPanel(container, "Log in");
    await act(async () => within(panel).getByRole("tab", { name: /assertions/i }).click());
    expect(panel.querySelector('[data-testid$="-rules-stand-in"]')?.textContent).toBe("1 rule");
  });

  it("without the health check editor the Assertions tab says where rules are edited", async () => {
    const { container } = render(<FieldHarness noHost />);
    const panel = await openPanel(container, "Log in");
    await act(async () => within(panel).getByRole("tab", { name: /assertions/i }).click());
    expect(panel.textContent).toContain("edited inside the health check editor");
  });
});

describe("HttpStepsField: secrets", () => {
  it("Insert secret writes ${{ env.NAME }} and adds the mapping in the same update", async () => {
    const seen: FormState[] = [];
    const { container } = render(
      <FieldHarness
        initial={{ secretEnv: undefined }}
        onState={(state) => seen.push(state)}
      />,
    );
    const panel = await openPanel(container, "Who am I");
    await act(async () =>
      within(panel).getByRole("button", { name: "Insert secret into URL" }).click(),
    );
    await flush();
    const pick = within(document.body).getByRole("option", { name: "service_token" });
    await act(async () => {
      pick.click();
    });
    const last = seen.at(-1);
    // No caret was recorded (the field never had focus), so the secret goes at the end.
    expect((last?.steps?.[1] as { url: string }).url).toBe("https://api.example.com/api/me${{ env.SERVICE_TOKEN }}");
    expect(last?.secretEnv).toEqual({ SERVICE_TOKEN: "${{ secrets.service_token }}" });
  });

  it("removing the last use of a secret removes its mapping", async () => {
    const seen: FormState[] = [];
    const { container } = render(<FieldHarness onState={(state) => seen.push(state)} />);
    const panel = await openPanel(container, "Log in");
    await typeInto(within(panel).getByLabelText("Request body"), '{"user":"monitor"}');
    expect(seen.at(-1)?.secretEnv).toBeUndefined();
    expect((seen.at(-1)?.steps?.[0] as { body: string }).body).toBe('{"user":"monitor"}');
  });

  it("shows the mapping read only under Advanced", async () => {
    const { container, getByRole } = render(<FieldHarness />);
    await act(async () => getByRole("button", { name: /advanced/i }).click());
    expect(container.textContent).toContain("${{ env.API_PASSWORD }}");
    expect(container.textContent).toContain("api_password");
    expect(container.querySelector("input[value='api_password']")).toBeNull();
  });

  it("cannot insert a secret where the form cannot patch the mapping", async () => {
    const { container } = render(<FieldHarness noFormChange />);
    const panel = await openPanel(container, "Who am I");
    const button = within(panel).getByRole("button", { name: "Insert secret into URL" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

describe("HttpStepsField: problems", () => {
  it("puts a problem on the right card and opens the panel on the tab that has it", async () => {
    const { container } = render(
      <FieldHarness
        issues={[
          { path: [1, "extract", 0, "variable"], message: "Use letters, digits and underscores" },
        ]}
      />,
    );
    const second = card(container, "Who am I");
    expect(second.textContent).toContain("Extract 1 variable: use letters, digits and underscores");
    expect(card(container, "Log in").textContent).not.toContain("Use letters");
    const panel = await openPanel(container, "Who am I");
    expect(within(panel).getByRole("tab", { name: /extract/i }).getAttribute("aria-selected")).toBe("true");
    expect(panel.textContent).toContain("Use letters, digits and underscores");
  });

  it("flags a reference to a step that has not run yet, from the stored schema", () => {
    const early = [{ ...flow[0]!, url: "https://x.test/${{ steps.who_am_i.user_id }}" }, flow[1]!];
    const { container } = render(<FieldHarness initial={{ steps: early }} />);
    expect(card(container, "Log in").textContent).toContain("does not run before this step");
  });
});

describe("HttpStepsField: test results", () => {
  it("maps the trace onto the cards: badge, status and duration", () => {
    const { container } = render(
      <FieldHarness test={testState({ values: { trace: failedTrace, failedStep: "who_am_i", failureReason: "401" } })} />,
    );
    const badge = (title: string) => card(container, title).querySelector("[data-step-badge]");
    expect(badge("Log in")?.getAttribute("data-step-badge")).toBe("passed");
    expect(badge("Log in")?.textContent).toContain("118");
    expect(badge("Who am I")?.getAttribute("data-step-badge")).toBe("failed");
    expect(badge("Log out")?.getAttribute("data-step-badge")).toBe("skipped");
    expect(container.textContent).toContain("Stopped at Who am I: status code should equal 200, but was 401.");
  });

  it("every step is not run before a test", () => {
    const { container } = render(<FieldHarness />);
    expect(card(container, "Log in").querySelector("[data-step-badge]")?.getAttribute("data-step-badge")).toBe("notRun");
  });

  it("clicking a badge opens the step's masked request and response", async () => {
    const { container } = render(
      <FieldHarness test={testState({ values: { trace: failedTrace } })} />,
    );
    const badge = card(container, "Who am I").querySelector("[data-step-badge]") as HTMLButtonElement;
    await act(async () => badge.click());
    await flush();
    const drawer = document.querySelector('[data-testid="http-step-result"]') as HTMLElement;
    expect(drawer.textContent).toContain("Unauthorized");
    expect(drawer.textContent).toContain("status code should equal 200, but was 401");
    expect(drawer.textContent).toContain("••••••");
    expect(drawer.textContent).not.toContain("Bearer eyJ");
  });

  it("Test flow runs the whole flow and Run up to this step cuts it", async () => {
    const calls: Array<{ upToStepId?: string } | undefined> = [];
    const { container, getByRole } = render(
      <FieldHarness test={testState({ run: async (args) => { calls.push(args); return undefined; } })} />,
    );
    await act(async () => getByRole("button", { name: "Test flow" }).click());
    expect(calls.at(-1)).toBeUndefined();
    const panel = await openPanel(container, "Who am I");
    await act(async () => within(panel).getByRole("button", { name: /run up to this step/i }).click());
    expect(calls.at(-1)).toEqual({ upToStepId: "who_am_i" });
  });

  it("says why a test cannot run and disables the buttons", () => {
    const { getByRole, container } = render(
      <FieldHarness test={testState({ canRun: false, disabledReason: "Fix the settings first." })} />,
    );
    expect((getByRole("button", { name: "Test flow" }) as HTMLButtonElement).disabled).toBe(true);
    expect(container.textContent).toContain("Fix the settings first.");
  });

  it("marks results out of date once the flow changed", () => {
    const { container } = render(
      <FieldHarness test={testState({ stale: true, values: { trace: failedTrace, stepsPassed: 1, stepsTotal: 3 } })} />,
    );
    expect(container.textContent).toContain("The flow changed since this test.");
  });

  it("shows a running test on every card", () => {
    const { container } = render(<FieldHarness test={testState({ running: true })} />);
    expect(card(container, "Log in").querySelector("[data-step-badge]")?.getAttribute("data-step-badge")).toBe("running");
  });
});

describe("HttpStepsField: read only", () => {
  it("hands out no reorder, delete or add controls", () => {
    const { container, queryByRole } = render(<FieldHarness disabled />);
    expect(container.querySelector('button[aria-label*="Move"]')).toBeNull();
    expect(
      (queryByRole("button", { name: /add step/i }) as HTMLButtonElement | null)?.disabled ?? true,
    ).toBe(true);
  });
});

describe("HttpStepsField: reporting to the form", () => {
  it("reports the problems only the editor can see, so the form can block Save", () => {
    const reports: Array<Array<{ path: ReadonlyArray<string | number>; message: string }>> = [];
    const early = [{ ...flow[0]!, url: "https://x.test/${{ steps.who_am_i.user_id }}" }, flow[1]!];
    render(<FieldHarness initial={{ steps: early }} reportIssues={(issues) => reports.push([...issues])} />);
    const last = reports.at(-1) ?? [];
    expect(last).toContainEqual({
      path: [0, "url"],
      message: expect.stringContaining("does not run before this step"),
    });
  });

  it("reports an empty list once the problems are gone and when the editor unmounts", () => {
    const reports: number[] = [];
    const view = render(<FieldHarness reportIssues={(issues) => reports.push(issues.length)} />);
    expect(reports.at(-1)).toBe(0);
    view.unmount();
    expect(reports.at(-1)).toBe(0);
  });
});

describe("HttpStepsField: the form's own completion", () => {
  it("offers environment values next to step variables", async () => {
    const { container } = render(
      <FieldHarness
        completionProvider={({ value, cursor }) => {
          const open = value.slice(0, cursor).lastIndexOf("{{");
          return open === -1
            ? null
            : {
                replaceStart: open + 3,
                replaceEnd: cursor,
                items: [{ label: "environment.baseUrl", insertText: "environment.baseUrl }}" }],
              };
        }}
      />,
    );
    const panel = await openPanel(container, "Who am I");
    const url = within(panel).getByRole("combobox", { name: "URL" });
    await typeInto(url, "{{ ");
    await act(async () => fireEvent.keyUp(url));
    await flush();
    expect(document.body.textContent).toContain("environment.baseUrl");
    expect(document.body.textContent).toContain("steps.log_in.token");
  });
});

describe("HttpStepsField: Insert secret at the caret", () => {
  it("writes the secret where the caret was, not at the end", async () => {
    const seen: FormState[] = [];
    const { container } = render(<FieldHarness initial={{ secretEnv: undefined }} onState={(s) => seen.push(s)} />);
    const panel = await openPanel(container, "Who am I");
    const url = within(panel).getByRole("combobox", { name: "URL" }) as HTMLInputElement;
    await typeInto(url, "https://x.test/a/b");
    await act(async () => {
      url.focus();
      url.setSelectionRange(15, 15);
      fireEvent.blur(url);
    });
    await act(async () => within(panel).getByRole("button", { name: "Insert secret into URL" }).click());
    await flush();
    await act(async () => {
      within(document.body).getByRole("option", { name: "service_token" }).click();
    });
    expect((seen.at(-1)?.steps?.[1] as { url: string }).url).toBe("https://x.test/${{ env.SERVICE_TOKEN }}a/b");
  });

  it("replaces a selection", async () => {
    const seen: FormState[] = [];
    const { container } = render(<FieldHarness initial={{ secretEnv: undefined }} onState={(s) => seen.push(s)} />);
    const panel = await openPanel(container, "Who am I");
    const url = within(panel).getByRole("combobox", { name: "URL" }) as HTMLInputElement;
    await typeInto(url, "https://x.test/XX/b");
    await act(async () => {
      url.focus();
      url.setSelectionRange(15, 17);
      fireEvent.blur(url);
    });
    await act(async () => within(panel).getByRole("button", { name: "Insert secret into URL" }).click());
    await flush();
    await act(async () => {
      within(document.body).getByRole("option", { name: "service_token" }).click();
    });
    expect((seen.at(-1)?.steps?.[1] as { url: string }).url).toBe("https://x.test/${{ env.SERVICE_TOKEN }}/b");
  });
});
