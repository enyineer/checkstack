import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { ActionCard } from "@checkstack/ui";
import { AutomationNameField } from "../components/AutomationNameField";
import { SaveBlockersSummary } from "../components/SaveBlockersSummary";
import { summarizeBlockingIssues } from "./blocking-issues";
import { focusBlocker } from "./focus-blocker";
import { FIELD_KEYS, triggerKey } from "./validation-visibility";
import {
  ValidationVisibilityProvider,
  useCardErrorVisibility,
  useValidationVisibilityState,
} from "./validation-visibility-context";

function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const TriggerErrorCard: React.FC = () => {
  const { visible, touch } = useCardErrorVisibility({
    key: triggerKey({ id: "t1", index: 0 }),
  });
  return (
    <div onBlur={touch}>
      <ActionCard
        id="t1"
        title="Trigger"
        errors={visible ? ["Pick an event"] : undefined}
      />
      <button type="button" data-testid="leave-card" onClick={touch}>
        leave
      </button>
    </div>
  );
};

/** Mirrors how AutomationEditPage wires the pieces together. */
const Form: React.FC = () => {
  const visibility = useValidationVisibilityState();
  const [name, setName] = React.useState("");
  const nameError = name.trim() ? undefined : "Name is required";
  const blockers = summarizeBlockingIssues({
    nameError,
    runAsError: "A service account is required",
    definitionIssues: [{ path: ["triggers", 0], message: "Pick an event" }],
  });
  return (
    <ValidationVisibilityProvider controller={visibility}>
      <AutomationNameField
        value={name}
        onChange={setName}
        error={nameError}
        showError={visibility.isVisible(FIELD_KEYS.name)}
        onTouched={() => visibility.markTouched(FIELD_KEYS.name)}
      />
      <TriggerErrorCard />
      <SaveBlockersSummary
        blockers={blockers}
        submitted={visibility.submitted}
        onResolve={(blocker) => focusBlocker({ blocker })}
      />
      <button
        type="button"
        onClick={() => {
          visibility.markSubmitted();
          setTimeout(() => focusBlocker({ blocker: blockers[0]! }), 0);
        }}
      >
        Save
      </button>
    </ValidationVisibilityProvider>
  );
};

describe("validation visibility in the editor", () => {
  it("shows no red errors on an untouched form and words the summary neutrally", () => {
    const { queryByText, getByText } = render(<Form />);
    expect(queryByText("Name is required")).toBeNull();
    expect(queryByText("Pick an event")).toBeNull();
    expect(getByText("3 things to finish before saving")).toBeTruthy();
  });

  it("reveals only the touched field's error", () => {
    const { getByPlaceholderText, queryByText } = render(<Form />);
    const input = getByPlaceholderText(/Open Jira issue/);
    typeInto(input, "x");
    typeInto(input, "");
    act(() => {
      fireEvent.blur(input);
    });
    expect(queryByText("Name is required")).not.toBeNull();
    expect(queryByText("Pick an event")).toBeNull();
  });

  it("does not touch a field that was only tabbed through", () => {
    const { getByPlaceholderText, queryByText } = render(<Form />);
    const input = getByPlaceholderText(/Open Jira issue/);
    act(() => {
      input.focus();
      fireEvent.blur(input);
    });
    expect(queryByText("Name is required")).toBeNull();
  });

  it("reveals a card's errors once it was touched", () => {
    const { getByTestId, queryByText } = render(<Form />);
    expect(queryByText("Pick an event")).toBeNull();
    fireEvent.click(getByTestId("leave-card"));
    expect(queryByText("Pick an event")).not.toBeNull();
    expect(queryByText("Name is required")).toBeNull();
  });

  it("reveals everything on a save attempt, focuses the first problem and switches to the warning wording", async () => {
    const { getByText, queryByText, getByPlaceholderText } = render(<Form />);
    fireEvent.click(getByText("Save"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(queryByText("Name is required")).not.toBeNull();
    expect(queryByText("Pick an event")).not.toBeNull();
    expect(getByText("3 issues to fix")).toBeTruthy();
    expect(document.activeElement).toBe(getByPlaceholderText(/Open Jira issue/));
  });
});

describe("focusBlocker", () => {
  it("focuses the first card showing an error for a definition blocker", () => {
    const { container } = render(
      <ActionCard id="a" title="Step" errors={["bad"]} />,
    );
    const focused = focusBlocker({
      blocker: { message: "x", target: { kind: "definition" } },
      root: container,
    });
    expect(focused?.tagName).toBe("BUTTON");
  });
});
