import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { PerformanceProvider } from "@checkstack/ui";
import type { CheckStep } from "@checkstack/healthcheck-browser-common";
import { CheckStepEditor } from "./CheckStepEditor";

afterEach(cleanup);

const screen = new Proxy({} as ReturnType<typeof within>, {
  get: (_target, property) => (within(document.body) as never)[property],
});

function type(element: HTMLElement, value: string) {
  element.focus();
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}

const START: CheckStep = {
  id: "check_signin",
  type: "check",
  matcher: "toBeVisible",
  target: { role: "button", name: "Sign in", fallbacks: [{ css: "#go" }] },
};

const Host: React.FC<{ onStep: (step: CheckStep) => void }> = ({ onStep }) => {
  const [step, setStep] = React.useState(START);
  return (
    <PerformanceProvider>
      <CheckStepEditor
        idPrefix="t"
        step={step}
        onChange={(next) => {
          setStep(next);
          onStep(next);
        }}
      />
      <output data-testid="json">{JSON.stringify(step)}</output>
    </PerformanceProvider>
  );
};

describe("CheckStepEditor", () => {
  it("shows the same check as a Playwright line, and edits there reach the form", () => {
    const steps: CheckStep[] = [];
    render(<Host onStep={(step) => steps.push(step)} />);
    fireEvent.click(screen.getByRole("radio", { name: "Playwright" }));
    const input = screen.getByLabelText("Playwright expect line") as HTMLInputElement;
    expect(input.value).toBe("expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()");
    type(input, "expect(page).toHaveURL(/dashboard/)");
    expect(steps.at(-1)).toMatchObject({ matcher: "toHaveURL", expected: { regex: "dashboard" } });
    expect(steps.at(-1)?.target).toBeUndefined();
    // Back to the form: the matcher is the page matcher now.
    fireEvent.click(screen.getByRole("radio", { name: "Form" }));
    expect(screen.getByText("Check the page")).toBeTruthy();
    expect(screen.getByLabelText("Regular expression")).toBeTruthy();
  });

  it("shows the column of a syntax error and keeps the last valid step", () => {
    const steps: CheckStep[] = [];
    render(<Host onStep={(step) => steps.push(step)} />);
    fireEvent.click(screen.getByRole("radio", { name: "Playwright" }));
    const input = screen.getByLabelText("Playwright expect line") as HTMLInputElement;
    type(input, "expect(page.getByRole('button')).toBeVisble()");
    expect(steps).toHaveLength(0);
    expect(document.body.textContent).toMatch(/Column \d+:/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("keeps the fallbacks when the text keeps the same primary locator", () => {
    const steps: CheckStep[] = [];
    render(<Host onStep={(step) => steps.push(step)} />);
    fireEvent.click(screen.getByRole("radio", { name: "Playwright" }));
    type(
      screen.getByLabelText("Playwright expect line"),
      "expect(page.getByRole('button', { name: 'Sign in' })).not.toBeVisible()",
    );
    expect(steps.at(-1)?.not).toBe(true);
    expect(steps.at(-1)?.target?.fallbacks).toEqual([{ css: "#go" }]);
  });

  it("form edits update the text view", () => {
    render(<Host onStep={() => {}} />);
    fireEvent.click(screen.getByLabelText("Not (the opposite)"));
    fireEvent.click(screen.getByRole("radio", { name: "Playwright" }));
    expect((screen.getByLabelText("Playwright expect line") as HTMLInputElement).value).toContain(".not.toBeVisible()");
  });

  it("shows the form's step after the form undid what was typed", () => {
    render(<Host onStep={() => {}} />);
    const field = () => screen.getByLabelText("Playwright expect line") as HTMLInputElement;
    const view = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
    view("Playwright");
    type(field(), "expect(page.getByRole('button', { name: 'Sign in' })).not.toBeVisible()");
    view("Form");
    fireEvent.click(screen.getByLabelText("Not (the opposite)"));
    view("Playwright");
    expect(field().value).toBe("expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()");
    view("Form");
    fireEvent.click(screen.getByLabelText("Not (the opposite)"));
    view("Playwright");
    expect(field().value).toBe("expect(page.getByRole('button', { name: 'Sign in' })).not.toBeVisible()");
  });
});
