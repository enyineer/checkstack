import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent } from "@testing-library/react";
import {
  adminPersona,
  cleanup,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { AutomationApi, type EventCheckResult } from "@checkstack/automation-common";
import { EventCheckDialog } from "./EventCheckDialog";

afterEach(() => cleanup());

/** Type into a controlled field (Bun + React quirk: finish with a keyup). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const result: EventCheckResult = {
  source: "sample",
  payload: {},
  headline: "Would fire",
  wouldFire: true,
  triggers: [],
  conditions: [],
};

async function renderCheck(inputs: unknown[]) {
  const view = await renderPlugin({
    ui: <EventCheckDialog open onOpenChange={() => {}} automationId="auto-1" />,
    as: adminPersona(),
    apis: [
      mockApi(AutomationApi, {
        checkEvent: async (input: unknown) => {
          inputs.push(input);
          return result;
        },
      }),
    ],
  });
  fireEvent.click(await view.findByRole("button", { name: /^Advanced/ }));
  return view;
}

const payloadField = (): HTMLTextAreaElement => {
  const el = document.querySelector<HTMLTextAreaElement>("#event-check-payload");
  if (!el) throw new Error("missing the payload field");
  return el;
};

describe("EventCheckDialog", () => {
  it("says the event is missing instead of a dead button", async () => {
    const inputs: unknown[] = [];
    const view = await renderCheck(inputs);
    const check = await view.findByRole("button", { name: "Check this event" });
    expect(check.hasAttribute("disabled")).toBe(false);
    fireEvent.click(check);
    expect(await view.findByText("Write the event first.")).toBeTruthy();
    expect(inputs).toHaveLength(1);
  });

  it("checks the typed payload on Ctrl/Cmd + Enter", async () => {
    const inputs: unknown[] = [];
    const view = await renderCheck(inputs);
    await view.findByRole("button", { name: "Check this event" });
    typeInto(payloadField(), '{"severity": "high"}');
    fireEvent.keyDown(payloadField(), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(inputs).toHaveLength(2));
    expect(inputs[1]).toMatchObject({ payload: { severity: "high" } });
  });
});
