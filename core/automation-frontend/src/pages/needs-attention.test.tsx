import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { Automation } from "@checkstack/automation-common";
import { NeedsAttention } from "./AutomationsListPanel";

afterEach(() => cleanup());

const base = { id: "a1", name: "Slow checks" } as Automation;

describe("the automations list says which automation cannot run as written", () => {
  it("shows a badge and the first reason, without opening the automation", () => {
    const view = render(
      <NeedsAttention
        automation={{
          ...base,
          needsAttention: { reasons: ['When 1: No field "p95LatencyMs".', "Step 2: Unknown action."] },
        }}
      />,
    );
    expect(view.getByText("Needs attention")).toBeTruthy();
    expect(view.getByText('When 1: No field "p95LatencyMs".')).toBeTruthy();
  });

  it("shows nothing for a fine automation, or one an older server did not check", () => {
    const view = render(<NeedsAttention automation={base} />);
    expect(view.container.textContent).toBe("");
    cleanup();
    const empty = render(<NeedsAttention automation={{ ...base, needsAttention: { reasons: [] } }} />);
    expect(empty.container.textContent).toBe("");
  });
});
