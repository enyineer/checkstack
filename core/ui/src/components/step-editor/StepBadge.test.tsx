import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { StepBadge } from "./StepBadge";
import { StepVariablesPanel } from "./StepVariablesPanel";
import { StepTestDrawer } from "./StepTestDrawer";
import { MASKED_VALUE } from "./step-variables-panel.logic";

afterEach(cleanup);

describe("StepBadge", () => {
  it("reads status, duration and variable count with an accessible name", () => {
    const { getByLabelText } = render(
      <StepBadge status="passed" durationMs={142} variableCount={3} />,
    );
    const badge = getByLabelText("Last run: passed, 142 ms, 3 variables");
    expect(badge.textContent).toContain("Passed");
    expect(badge.textContent).toContain("142 ms");
    expect(badge.textContent).toContain("3 variables");
  });

  it("becomes a button that opens the test result when given onClick", () => {
    const onClick = mock(() => {});
    const { getByRole } = render(<StepBadge status="failed" durationMs={900} onClick={onClick} />);
    fireEvent.click(getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(getByRole("button").textContent).toContain("Open test result");
  });
});

describe("StepVariablesPanel", () => {
  const groups = [
    {
      stepId: "login",
      title: "Log in",
      variables: [
        { name: "token", sensitive: true },
        { name: "status", type: "number" },
      ],
    },
  ];

  it("lists variables by step with last values and masks sensitive ones", () => {
    const { container } = render(
      <StepVariablesPanel
        groups={groups}
        values={{ login: { token: "super-secret-token", status: 200 } }}
      />,
    );
    expect(container.textContent).toContain("Log in");
    expect(container.textContent).toContain("200");
    expect(container.textContent).toContain(MASKED_VALUE);
    expect(container.textContent).not.toContain("super-secret-token");
  });

  it("explains the empty state", () => {
    const { container } = render(<StepVariablesPanel groups={[]} />);
    expect(container.textContent).toContain("No variables yet");
  });

  it("copies the template reference of a variable", () => {
    const copied: string[] = [];
    const { getByLabelText } = render(
      <StepVariablesPanel groups={groups} onCopyReference={(text) => copied.push(text)} />,
    );
    fireEvent.click(getByLabelText("Copy reference to status from Log in"));
    expect(copied).toEqual(["${{ steps.login.status }}"]);
  });
});

describe("StepTestDrawer", () => {
  it("lays out heading, status, inputs, actions and result inline", () => {
    const { getByTestId, getByText } = render(
      <StepTestDrawer
        title="Test this step"
        description="Runs with fake data"
        status={<span>badge</span>}
        inputs={<p>inputs</p>}
        actions={<button type="button">Run</button>}
        result={<p>the result</p>}
      />,
    );
    expect(getByTestId("step-test").getAttribute("aria-label")).toBe("Test this step");
    expect(getByText("Runs with fake data")).toBeTruthy();
    expect(getByText("badge")).toBeTruthy();
    expect(getByText("Run")).toBeTruthy();
    expect(getByTestId("step-test-result").textContent).toBe("the result");
  });

  it("renders nothing of the result wrapper before there is a result", () => {
    const { queryByTestId } = render(<StepTestDrawer title="Test" />);
    expect(queryByTestId("step-test-result")).toBeNull();
  });

  it("opens as a drawer only while open", () => {
    const { rerender } = render(
      <StepTestDrawer title="Step 2 trace" variant="drawer" open={false} onOpenChange={() => {}} />,
    );
    expect(document.body.textContent).not.toContain("Step 2 trace");
    rerender(
      <StepTestDrawer title="Step 2 trace" variant="drawer" open onOpenChange={() => {}} />,
    );
    expect(document.body.textContent).toContain("Step 2 trace");
  });
});

describe("StepBadge while a step runs", () => {
  it("has a mark of its own, like every other state", () => {
    const { container, getByLabelText } = render(<StepBadge status="running" />);
    expect(getByLabelText("Last run: running").textContent).toBe("Running");
    expect(container.querySelector("svg.lucide-loader-circle, svg.lucide-loader2")).not.toBeNull();
  });
});
