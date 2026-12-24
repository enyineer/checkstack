import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { ActionCard } from "@checkstack/ui";
import { AutomationNameField } from "../components/AutomationNameField";
import { summarizeBlockingIssues } from "./blocking-issues";
import { focusBlocker } from "./focus-blocker";
import { FIELD_KEYS, triggerKey } from "./validation-visibility";
import {
  CardListBoundary,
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

const TriggerErrorCard: React.FC<{ index?: number }> = ({ index = 0 }) => {
  const [open, setOpen] = React.useState(false);
  const { visible, touch } = useCardErrorVisibility({
    key: triggerKey({ id: `t${index}`, index }),
    path: ["triggers", index],
    open: () => setOpen(true),
  });
  return (
    <div onBlur={touch}>
      <ActionCard id={`t${index}`} title="Trigger" defaultExpanded={false} errors={visible ? ["Pick an event"] : undefined} />
      <button type="button" data-testid={`leave-card-${index}`} onClick={touch}>
        leave
      </button>
      {open && <p>editor of trigger {index}</p>}
    </div>
  );
};

/** Mirrors how AutomationEditPage wires the pieces together. */
const Form: React.FC<{ stored?: boolean }> = ({ stored }) => {
  const [added, setAdded] = React.useState(false);
  const visibility = useValidationVisibilityState();
  const [name, setName] = React.useState("");
  const nameError = name.trim() ? undefined : "Name is required";
  const blockers = summarizeBlockingIssues({
    nameError,
    runAsError: "A service account is required",
    definitionIssues: [{ path: ["triggers", 0], message: "Pick an event" }],
  });
  return (
    <ValidationVisibilityProvider controller={visibility} stored={stored}>
      <AutomationNameField
        value={name}
        onChange={setName}
        error={nameError}
        showError={visibility.isVisible(FIELD_KEYS.name)}
        onTouched={() => visibility.markTouched(FIELD_KEYS.name)}
      />
      <CardListBoundary>
        <TriggerErrorCard />
        {added && <TriggerErrorCard index={1} />}
      </CardListBoundary>
      <button type="button" onClick={() => setAdded(true)}>
        Add
      </button>
      <button
        type="button"
        onClick={() => visibility.openCard(["triggers", 0, "config", "cron"])}
      >
        Show the problem
      </button>
      <button
        type="button"
        onClick={() => {
          visibility.markSubmitted();
          if (blockers[0]?.target.kind === "field") {
            focusBlocker({ field: blockers[0].target.field });
          }
        }}
      >
        Save
      </button>
    </ValidationVisibilityProvider>
  );
};

describe("validation visibility in the editor", () => {
  it("shows no red errors on an untouched new form", () => {
    const { queryByText } = render(<Form />);
    expect(queryByText("Name is required")).toBeNull();
    expect(queryByText("Pick an event")).toBeNull();
  });

  it("reveals only the touched field's error", () => {
    const { getByPlaceholderText, queryByText } = render(<Form />);
    const input = getByPlaceholderText(/Open a Jira issue/);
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
    const input = getByPlaceholderText(/Open a Jira issue/);
    act(() => {
      input.focus();
      fireEvent.blur(input);
    });
    expect(queryByText("Name is required")).toBeNull();
  });

  it("reveals a card's errors once it was touched", () => {
    const { getByTestId, queryByText } = render(<Form />);
    expect(queryByText("Pick an event")).toBeNull();
    fireEvent.click(getByTestId("leave-card-0"));
    expect(queryByText("Pick an event")).not.toBeNull();
    expect(queryByText("Name is required")).toBeNull();
  });

  it("reveals everything on a save attempt, and focuses the first problem", async () => {
    const { getByText, queryByText, getByPlaceholderText } = render(<Form />);
    fireEvent.click(getByText("Save"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(queryByText("Name is required")).not.toBeNull();
    expect(queryByText("Pick an event")).not.toBeNull();
    expect(document.activeElement).toBe(getByPlaceholderText(/Open a Jira issue/));
  });

  it("shows the problems of a saved automation right away, but not those of a card added now", () => {
    const { getByText, queryAllByText, getByTestId } = render(<Form stored />);
    expect(queryAllByText("Pick an event")).toHaveLength(1);
    fireEvent.click(getByText("Add"));
    expect(queryAllByText("Pick an event")).toHaveLength(1);
    fireEvent.click(getByTestId("leave-card-1"));
    expect(queryAllByText("Pick an event")).toHaveLength(2);
  });

  it("opens the card that has the problem", () => {
    const { getByText, queryByText } = render(<Form />);
    expect(queryByText(/editor of trigger/)).toBeNull();
    fireEvent.click(getByText("Show the problem"));
    expect(queryByText(/editor of trigger/)).not.toBeNull();
  });
});
