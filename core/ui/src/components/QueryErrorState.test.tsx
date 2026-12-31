import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, jest } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { ErrorDetailsProvider } from "./errorDetails";
import { LoadingSkeleton } from "./LoadingSkeleton";
import { QueryErrorState } from "./QueryErrorState";

afterEach(() => cleanup());

const http = (status: number, message: string) => Object.assign(new Error(message), { status });
const onRetry = () => {};

describe("QueryErrorState", () => {
  it("says what failed and one plain sentence for a server fault", () => {
    const view = render(
      <QueryErrorState error={http(500, "Internal Server Error")} resource="systems" onRetry={onRetry} />,
    );
    expect(view.getByText("Could not load the systems.")).toBeTruthy();
    expect(view.getByText("Something went wrong on the server. Try again in a moment.")).toBeTruthy();
    expect(view.container.textContent).not.toContain("Internal Server Error");
  });

  it("adds what the failure means for the rest of the page", () => {
    const hint = "The status reflects health checks only.";
    for (const compact of [true, false]) {
      const view = render(<QueryErrorState compact={compact} error={http(500, "x")} resource="alerts" hint={hint} />);
      expect(view.container.textContent).toContain(`Try again in a moment. ${hint}`);
      cleanup();
    }
  });

  it("does not name the product under a public page's own title", () => {
    const error = new TypeError("Failed to fetch");
    const inside = render(<QueryErrorState error={error} resource="systems" />);
    expect(inside.getByText("Checkstack cannot be reached. Trying again...")).toBeTruthy();
    cleanup();
    const page = render(<QueryErrorState error={error} title="This page is not available." />);
    expect(page.getByText("Trying again...")).toBeTruthy();
    expect(page.container.textContent).not.toContain("Checkstack");
  });

  it("offers the raw text to signed-in people only, folded away", () => {
    const error = http(500, 'relation "x" does not exist');
    const guest = render(<QueryErrorState error={error} />);
    expect(guest.queryByRole("button", { name: "Details" })).toBeNull();
    cleanup();
    const admin = render(
      <ErrorDetailsProvider show>
        <QueryErrorState error={error} />
      </ErrorDetailsProvider>,
    );
    expect(admin.container.textContent).not.toContain("relation");
    fireEvent.click(admin.getByRole("button", { name: "Details" }));
    expect(admin.container.textContent).toContain('relation "x" does not exist');
    cleanup();
    // A public page opened inside the app closes it again.
    const inside = render(
      <ErrorDetailsProvider show>
        <ErrorDetailsProvider show={false}>
          <QueryErrorState error={error} />
        </ErrorDetailsProvider>
      </ErrorDetailsProvider>,
    );
    expect(inside.queryByRole("button", { name: "Details" })).toBeNull();
  });

  it("keeps the server's own words from people who are not signed in", () => {
    for (const error of [http(400, "Host db-1.internal is down"), http(404, "Page acme-secret not found")]) {
      for (const compact of [true, false]) {
        const view = render(<QueryErrorState compact={compact} error={error} />);
        expect(view.container.textContent).not.toContain(error.message);
        cleanup();
      }
    }
    const insider = render(
      <ErrorDetailsProvider show>
        <QueryErrorState error={http(400, "Choose a region.")} />
      </ErrorDetailsProvider>,
    );
    expect(insider.getByText("Choose a region.")).toBeTruthy();
  });

  it("a lost connection says so and that the app is trying", () => {
    const view = render(<QueryErrorState error={new TypeError("Failed to fetch")} />);
    expect(view.getByText("Checkstack cannot be reached. Trying again...")).toBeTruthy();
  });

  it("a refusal is access denied, without a button that cannot help", () => {
    for (const compact of [true, false]) {
      const view = render(
        <QueryErrorState compact={compact} error={http(403, "Forbidden")} resource="incident" onRetry={onRetry} />,
      );
      expect(view.container.textContent).toContain("You do not have access to the incident.");
      expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
      expect(view.queryByRole("alert")).toBeNull();
      cleanup();
    }
  });
});

describe("LoadingSkeleton", () => {
  it("says that it is still at work after three seconds", () => {
    jest.useFakeTimers();
    try {
      const view = render(<LoadingSkeleton kind="table" />);
      act(() => void jest.advanceTimersByTime(2900));
      expect(view.queryByText("Still loading...")).toBeNull();
      act(() => void jest.advanceTimersByTime(200));
      expect(view.getByText("Still loading...")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
