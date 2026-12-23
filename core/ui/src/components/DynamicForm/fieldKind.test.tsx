import "@checkstack/test-dom-setup";
import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { z } from "zod";
import { defineForm, field } from "@checkstack/common";
import {
  demoStepsKind,
  demoUnrenderedKind,
  registerDemoStepsRenderer,
  type DemoStep,
} from "../../../stories/support/demoSteps";
import { DynamicForm } from "./DynamicForm";
import { loadAjv } from "./ajv-loader";
import type { JsonSchema } from "./types";

afterEach(cleanup);

/**
 * Type into a controlled field. Under Bun, react-dom is evaluated before the
 * DOM setup, so React detects a value change on keyup: focus first and finish
 * with a keyup (see storedSecretMarker.test.tsx).
 */
async function typeInto(el: HTMLElement, value: string): Promise<void> {
  await act(async () => {
    el.focus();
    fireEvent.focusIn(el);
    fireEvent.change(el, { target: { value } });
    fireEvent.keyUp(el);
  });
}
beforeAll(async () => {
  await loadAjv();
});

const schemaFor = (kind: typeof demoStepsKind): JsonSchema =>
  defineForm(
    z.object({ steps: field.custom(kind, { label: "Steps", description: "Ordered steps" }) }),
  ).toJsonSchema() as JsonSchema;

const steps: DemoStep[] = [
  { id: "login", name: "Log in", url: "https://example.com/login" },
  { id: "profile", name: "Get profile", url: "https://example.com/me" },
];

const Harness: React.FC<{
  kind: typeof demoStepsKind;
  initial?: DemoStep[];
  fieldErrors?: Record<string, string>;
  onValue?: (value: Record<string, unknown>) => void;
}> = ({ kind, initial = steps, fieldErrors, onValue }) => {
  const [value, setValue] = React.useState<Record<string, unknown>>({ steps: initial });
  return (
    <DynamicForm
      onDefaultsFilled={() => {}}
      schema={schemaFor(kind)}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValue?.(next);
      }}
      fieldErrors={fieldErrors}
    />
  );
};

describe("a plugin field kind in DynamicForm", () => {
  describe("without a registered renderer", () => {
    it("falls back to a JSON text editor with the value and a notice", () => {
      const { container, getByText } = render(<Harness kind={demoUnrenderedKind} />);
      const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
      expect(textarea.value).toContain('"id": "login"');
      expect(getByText(/edit the value as text/)).toBeTruthy();
    });

    it("emits the parsed value only while the text is valid", async () => {
      const seen: Array<Record<string, unknown>> = [];
      const { container } = render(
        <Harness kind={demoUnrenderedKind} onValue={(v) => seen.push(v)} />,
      );
      const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
      const before = seen.length;

      await typeInto(textarea, "[{");
      expect(seen.length).toBe(before);
      expect(container.textContent).toContain("Invalid JSON");

      await typeInto(textarea, JSON.stringify([{ id: "a", name: "A", url: "https://a" }]));
      expect(seen.at(-1)).toEqual({ steps: [{ id: "a", name: "A", url: "https://a" }] });
    });

    it("lists schema problems with the step position and keeps the old value", async () => {
      const seen: Array<Record<string, unknown>> = [];
      const { container } = render(
        <Harness kind={demoUnrenderedKind} onValue={(v) => seen.push(v)} />,
      );
      const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
      const before = seen.length;
      await typeInto(textarea, JSON.stringify([{ id: "a", name: 5, url: "https://a" }]));
      expect(seen.length).toBe(before);
      const problems = container.querySelector('[data-testid="structured-field-problems"]');
      expect(problems?.textContent).toContain("Step 1, Name: enter a text");
    });

    it("switches between JSON and YAML without losing the value", async () => {
      const { container, getByRole } = render(<Harness kind={demoUnrenderedKind} />);
      await act(async () => {
        fireEvent.click(getByRole("radio", { name: "YAML" }));
      });
      const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
      expect(textarea.value).toContain("- id: login");
      expect(textarea.value).not.toContain("{");
    });

    it("shows server issues with their step path", () => {
      const { container } = render(
        <Harness kind={demoUnrenderedKind} fieldErrors={{ "steps.1.url": "Enter a full URL" }} />,
      );
      const problems = container.querySelector('[data-testid="structured-field-problems"]');
      expect(problems?.textContent).toContain("Step 2, URL: enter a full URL");
      // Said once, with its place, and tied to the text it is about.
      expect(container.textContent?.match(/enter a full URL/gi)).toHaveLength(1);
      expect(container.querySelector("textarea")?.getAttribute("aria-describedby")).toContain(problems?.id ?? "none");
    });
  });

  describe("with a registered renderer", () => {
    beforeAll(() => registerDemoStepsRenderer());

    it("renders through FieldRendererSlot instead of the text editor", () => {
      const { container, getAllByText } = render(<Harness kind={demoStepsKind} />);
      expect(container.querySelector("textarea")).toBeNull();
      expect(container.querySelector('[data-testid$="demo-steps"]')).not.toBeNull();
      expect(getAllByText("Log in").length).toBeGreaterThan(0);
      expect(getAllByText("Get profile").length).toBeGreaterThan(0);
    });

    it("passes zod issues with paths so the right step card shows its error", () => {
      const { container } = render(
        <Harness
          kind={demoStepsKind}
          fieldErrors={{ "steps.1.url": "Enter a full URL", "steps.0.name": "Required" }}
        />,
      );
      const cards = [...container.querySelectorAll("[data-action-id]")];
      expect(cards).toHaveLength(2);
      expect(cards[0]!.textContent).toContain("name: Required");
      expect(cards[0]!.textContent).not.toContain("Enter a full URL");
      expect(cards[1]!.textContent).toContain("url: Enter a full URL");
    });

    it("writes edits back through onChange", () => {
      const seen: Array<Record<string, unknown>> = [];
      const { container } = render(<Harness kind={demoStepsKind} onValue={(v) => seen.push(v)} />);
      const addButton = [...container.querySelectorAll("button")].find(
        (b) => b.textContent === "Add step",
      )!;
      act(() => addButton.click());
      const value = seen.at(-1)!.steps as DemoStep[];
      expect(value).toHaveLength(3);
      expect(value[2]!.id).toBe("step-3");
    });
  });
});
