import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import { TemplateValueInput, type TemplateCompletionProvider } from "./TemplateValueInput";

/**
 * The completion popup shows the HIGHLIGHTED item's description below the
 * list, so context like "from step 'Open incident', earlier run for the same
 * issue" is visible without hovering a row.
 */
describe("TemplateValueInput completion description", () => {
  const provider: TemplateCompletionProvider = ({ value }) => ({
    heading: "Fields",
    replaceStart: 0,
    replaceEnd: value.length,
    items: [
      {
        label: "artifacts.open_incident.incident.incidentId",
        detail: "string",
        description: 'From step "Create Incident" (earlier run for the same issue).',
        insertText: "artifacts.open_incident.incident.incidentId",
      },
      { label: "trigger.payload.issueKey", detail: "string", insertText: "trigger.payload.issueKey" },
    ],
  });

  function setup() {
    const { container } = render(
      <TemplateValueInput
        value="art"
        onChange={() => {}}
        mode="expression"
        completionProvider={provider}
      />,
    );
    const input = within(container).getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.click(input);
    return { container, input };
  }

  it("shows the highlighted item's description", () => {
    const { container } = setup();
    expect(
      within(container).getByTestId("template-completion-description").textContent,
    ).toBe('From step "Create Incident" (earlier run for the same issue).');
  });

  it("hides the footer for an item without a description", () => {
    const { container, input } = setup();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(within(container).queryByTestId("template-completion-description")).toBeNull();
  });

  it("Escape closes the list and keeps it closed (keydown + keyup)", () => {
    const { container, input } = setup();
    expect(input.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyUp(input, { key: "Escape" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(within(container).queryByTestId("template-completion-description")).toBeNull();
  });
});
