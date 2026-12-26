import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { ActionCard } from "../ActionCard";
import { StepList, useStepList } from "./StepList";

interface Step {
  id: string;
  name: string;
}

afterEach(cleanup);

/** A host editor: a list with Add, Duplicate, Delete and the move buttons. */
const Editor: React.FC<{
  initial: Step[];
  disabled?: boolean;
  onSteps?: (steps: Step[]) => void;
  withClone?: boolean;
}> = ({ initial, disabled, onSteps, withClone = true }) => {
  const [steps, setSteps] = React.useState(initial);
  const change = (next: Step[]) => {
    setSteps(next);
    onSteps?.(next);
  };
  const list = useStepList<Step>({
    steps,
    onStepsChange: change,
    keyPrefix: "t",
    noun: "Check",
    cloneStep: withClone
      ? ({ step }) => ({ id: `${step.id}-copy`, name: `${step.name} copy` })
      : undefined,
    getLabel: ({ step }) => step.name,
  });
  return (
    <>
      <StepList
        list={list}
        disabled={disabled}
        emptyState={<p>Nothing here</p>}
        renderStep={({ step, stepKey, dragHandleProps, reorder, onDelete, onDuplicate }) => (
          <ActionCard
            id={stepKey}
            title={step.name}
            dragHandleProps={dragHandleProps}
            reorder={reorder}
            onDelete={onDelete}
            actions={
              onDuplicate
                ? [{ label: "Duplicate", onClick: onDuplicate }]
                : []
            }
          />
        )}
      />
      <button type="button" onClick={() => list.append({ id: "new", name: "New" })}>
        add
      </button>
      <button type="button" onClick={() => list.duplicateAt(0)}>
        dup-first
      </button>
    </>
  );
};

const names = () =>
  [...document.querySelectorAll("[data-action-id]")].map(
    (card) => card.querySelector("span.font-semibold")?.textContent,
  );
const button = (label: string) =>
  document.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
const liveRegion = () =>
  document.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? "";

const three: Step[] = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta" },
  { id: "c", name: "Gamma" },
];

describe("StepList", () => {
  it("renders every step in order and the empty state", () => {
    render(<Editor initial={three} />);
    expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
    cleanup();
    render(<Editor initial={[]} />);
    expect(document.body.textContent).toContain("Nothing here");
  });

  it("moves a step with the Move buttons and announces it", () => {
    const seen: Step[][] = [];
    render(<Editor initial={three} onSteps={(steps) => seen.push(steps)} />);
    act(() => button("Move Gamma up")!.click());
    expect(names()).toEqual(["Alpha", "Gamma", "Beta"]);
    expect(seen.at(-1)!.map((s) => s.id)).toEqual(["a", "c", "b"]);
    expect(liveRegion()).toContain("Check 3 (Gamma) moved to position 2 of 3.");

    act(() => button("Move Alpha down")!.click());
    expect(names()).toEqual(["Gamma", "Alpha", "Beta"]);
    expect(liveRegion()).toContain("Check 1 (Alpha) moved to position 2 of 3.");
  });

  it("disables Move up on the first step and Move down on the last", () => {
    render(<Editor initial={three} />);
    expect(button("Move Alpha up")!.disabled).toBe(true);
    expect(button("Move Alpha down")!.disabled).toBe(false);
    expect(button("Move Gamma down")!.disabled).toBe(true);
    expect(button("Move Gamma up")!.disabled).toBe(false);
  });

  it("keeps a card's identity across a move (stable keys)", () => {
    render(<Editor initial={three} />);
    const before = document.querySelector('[data-action-id]')!.getAttribute("data-action-id");
    act(() => button("Move Alpha down")!.click());
    const after = [...document.querySelectorAll("[data-action-id]")].map((c) =>
      c.getAttribute("data-action-id"),
    );
    expect(after).toContain(before!);
    expect(after[1]).toBe(before!);
  });

  it("offers a drag handle that a keyboard can reach", () => {
    render(<Editor initial={three} />);
    const handle = document.querySelector("[data-step-drag-handle]") as HTMLElement;
    expect(handle).not.toBeNull();
    expect(handle.getAttribute("aria-label")).toBe("Drag Alpha to reorder");
    expect(handle.getAttribute("role")).toBe("button");
    expect(handle.tabIndex).toBe(0);
    // dnd-kit wires the instructions the screen reader reads on focus.
    expect(handle.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.body.textContent).toContain("press Space, use the arrow keys");
  });

  it("appends and duplicates through the controller", () => {
    render(<Editor initial={three} />);
    const add = [...document.querySelectorAll("button")].find((b) => b.textContent === "add")!;
    act(() => add.click());
    expect(names().at(-1)).toBe("New");
    const dup = [...document.querySelectorAll("button")].find((b) => b.textContent === "dup-first")!;
    act(() => dup.click());
    expect(names().slice(0, 2)).toEqual(["Alpha", "Alpha copy"]);
  });

  it("does nothing for duplicateAt without cloneStep", () => {
    render(<Editor initial={three} withClone={false} />);
    const dup = [...document.querySelectorAll("button")].find((b) => b.textContent === "dup-first")!;
    act(() => dup.click());
    expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("deletes a step", () => {
    render(<Editor initial={three} />);
    act(() => button("Delete action")!.click());
    expect(names()).toEqual(["Beta", "Gamma"]);
  });

  it("hands out no drag or move controls while disabled", () => {
    render(<Editor initial={three} disabled />);
    expect(document.querySelector("[data-step-drag-handle]")).toBeNull();
    expect(button("Move Alpha down")).toBeNull();
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});
