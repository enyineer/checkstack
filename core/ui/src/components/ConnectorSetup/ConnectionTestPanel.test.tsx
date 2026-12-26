import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ConnectionTestPanel } from "./ConnectionTestPanel";
import type { ConnectionTestResult } from "./connection-test.logic";

afterEach(cleanup);

function deferred() {
  let resolve!: (result: ConnectionTestResult) => void;
  const promise = new Promise<ConnectionTestResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("ConnectionTestPanel", () => {
  it("starts idle with the hint and a Run test button", () => {
    const { getByRole, getByText } = render(<ConnectionTestPanel onTest={async () => ({ ok: true, message: "" })} idleHint="Try it" />);
    expect(getByText("Try it")).toBeTruthy();
    expect((getByRole("button", { name: "Run test" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("explains why it cannot run", () => {
    const { getByRole, getByText } = render(
      <ConnectionTestPanel onTest={async () => ({ ok: true, message: "" })} disabled disabledReason="Fill in the host first" />,
    );
    expect(getByText("Fill in the host first")).toBeTruthy();
    expect((getByRole("button", { name: "Run test" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows a running state, then the success with its duration", async () => {
    const run = deferred();
    const { getByRole, findByText } = render(<ConnectionTestPanel onTest={() => run.promise} />);
    fireEvent.click(getByRole("button", { name: "Run test" }));
    expect((getByRole("button", { name: "Testing..." }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => run.resolve({ ok: true, message: "Authenticated as bot", durationMs: 1250 }));
    expect(await findByText(/Authenticated as bot \(1.2 s\)/)).toBeTruthy();
    expect(getByRole("alert").textContent).toContain("Connection works");
  });

  it("shows a failure with its details collapsed until asked", async () => {
    const { getByRole, findByText, getByText } = render(
      <ConnectionTestPanel onTest={async () => ({ ok: false, message: "401 Unauthorized", details: "GET /auth -> 401" })} />,
    );
    fireEvent.click(getByRole("button", { name: "Run test" }));
    expect(await findByText("401 Unauthorized")).toBeTruthy();
    const details = getByText("GET /auth -> 401");
    expect(details.hasAttribute("hidden")).toBe(true);
    fireEvent.click(getByRole("button", { name: "Show details" }));
    expect(details.hasAttribute("hidden")).toBe(false);
  });

  it("shows a rejected test as a failure", async () => {
    const onTest = mock(async () => {
      throw new Error("network down");
    });
    const { getByRole, findByText } = render(<ConnectionTestPanel onTest={onTest} />);
    fireEvent.click(getByRole("button", { name: "Run test" }));
    expect(await findByText("network down")).toBeTruthy();
  });

  it("keeps the result until resetKey changes, then clears it", async () => {
    const onTest = async () => ({ ok: true, message: "All good" });
    const { getByRole, findByText, queryByText, rerender } = render(<ConnectionTestPanel onTest={onTest} resetKey="a" />);
    fireEvent.click(getByRole("button", { name: "Run test" }));
    await findByText("All good");
    rerender(<ConnectionTestPanel onTest={onTest} resetKey="a" />);
    expect(queryByText("All good")).not.toBeNull();
    rerender(<ConnectionTestPanel onTest={onTest} resetKey="b" />);
    await waitFor(() => expect(queryByText("All good")).toBeNull());
  });

  it("discards a run that finishes after the draft changed", async () => {
    const run = deferred();
    const { getByRole, queryByText, rerender } = render(<ConnectionTestPanel onTest={() => run.promise} resetKey="a" />);
    fireEvent.click(getByRole("button", { name: "Run test" }));
    rerender(<ConnectionTestPanel onTest={() => run.promise} resetKey="b" />);
    await act(async () => run.resolve({ ok: true, message: "Stale" }));
    expect(queryByText("Stale")).toBeNull();
    expect(getByRole("button", { name: "Run test" })).toBeTruthy();
  });
});
