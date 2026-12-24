import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { RunStatusPill, runPageStatus } from "./run-status-pill";

describe("the result of a run", () => {
  it("never calls a run with a failed step a success", () => {
    const run = { status: "success" as const, failedSteps: 1 };
    const { getByText, queryByText } = render(<RunStatusPill run={run} />);
    expect(getByText("Finished with errors")).toBeTruthy();
    expect(queryByText("Succeeded")).toBeNull();
    expect(runPageStatus({ run })).toEqual({ kind: "degraded", label: "Finished with errors" });
  });

  it("is a success when nothing failed", () => {
    expect(runPageStatus({ run: { status: "success", failedSteps: 0 } })).toEqual({
      kind: "up",
      label: "Succeeded",
    });
  });
});
