import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, useLocation, useNavigate } from "react-router";
import { ConfirmProvider } from "../components/ConfirmProvider";
import {
  useUnsavedChangesGuard,
  type UnsavedChangesGuard,
} from "./useUnsavedChangesGuard";

function mountGuard({ dirty }: { dirty: boolean }) {
  let current: UnsavedChangesGuard | undefined;
  const Probe = () => {
    current = useUnsavedChangesGuard({ dirty });
    return null;
  };
  const view = render(
    <ConfirmProvider>
      <Probe />
    </ConfirmProvider>,
  );
  return { view, guard: () => current as UnsavedChangesGuard };
}

describe("useUnsavedChangesGuard", () => {
  it("resolves true without a prompt when the form is clean", async () => {
    const { guard, view } = mountGuard({ dirty: false });
    expect(await guard().confirmDiscard()).toBe(true);
    expect(view.queryByText("Discard changes?")).toBeNull();
  });

  it("asks before discarding a dirty form and resolves true on confirm", async () => {
    const { guard, view } = mountGuard({ dirty: true });
    let result: Promise<boolean> | undefined;
    act(() => {
      result = guard().confirmDiscard();
    });
    expect(view.getByText("Discard changes?")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
    expect(await result).toBe(true);
  });

  it("resolves false when the user keeps editing", async () => {
    const { guard, view } = mountGuard({ dirty: true });
    let result: Promise<boolean> | undefined;
    act(() => {
      result = guard().confirmDiscard();
    });
    fireEvent.click(view.getByRole("button", { name: "Keep editing" }));
    expect(await result).toBe(false);
  });
});

describe("the discard prompt of every editor", () => {
  it("makes staying the filled, focused button", () => {
    const { guard, view } = mountGuard({ dirty: true });
    act(() => {
      void guard().confirmDiscard();
    });
    const stay = view.getByRole("button", { name: "Keep editing" });
    expect(document.activeElement).toBe(stay);
    expect(stay.className).toContain("bg-primary");
    expect(view.getByRole("button", { name: "Discard changes" }).className).not.toContain("bg-destructive");
    view.unmount();
  });
});

describe("a last step that is still open", () => {
  it("asks about the step and does not speak of lost changes", async () => {
    let guard: UnsavedChangesGuard | undefined;
    const Probe = () => {
      guard = useUnsavedChangesGuard({
        dirty: true,
        unfinished: { name: "confirming the channel", effect: "It receives nothing until then." },
      });
      return null;
    };
    const view = render(
      <ConfirmProvider>
        <Probe />
      </ConfirmProvider>,
    );
    let result: Promise<boolean> | undefined;
    act(() => {
      result = guard?.confirmDiscard();
    });
    expect(view.getByRole("dialog", { name: "Leave without confirming the channel?" })).toBeDefined();
    expect(view.queryByText("Discard changes?")).toBeNull();
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Stay here" }));
    fireEvent.click(view.getByRole("button", { name: "Leave" }));
    expect(await result).toBe(true);
    view.unmount();
  });
});

describe("useUnsavedChangesGuard in-app navigation", () => {
  function mountRouted({ dirty }: { dirty: boolean }) {
    const Page = () => {
      useUnsavedChangesGuard({ dirty });
      const location = useLocation();
      return (
        <>
          <span data-testid="where">{location.pathname + location.search}</span>
          <Link to="/elsewhere">leave</Link>
          <Link to="/editor?tab=2">same page</Link>
        </>
      );
    };
    return render(
      <MemoryRouter initialEntries={["/editor"]}>
        <ConfirmProvider>
          <Page />
        </ConfirmProvider>
      </MemoryRouter>,
    );
  }

  it("holds a link to another page while dirty and leaves on Discard", async () => {
    const view = mountRouted({ dirty: true });
    fireEvent.click(view.getByText("leave"));
    expect(view.getByTestId("where").textContent).toBe("/editor");
    expect(await view.findByText("Discard changes?")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(view.getByTestId("where").textContent).toBe("/elsewhere"));
  });

  it("stays on the page on Keep editing", async () => {
    const view = mountRouted({ dirty: true });
    fireEvent.click(view.getByText("leave"));
    fireEvent.click(await view.findByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(view.queryByText("Discard changes?")).toBeNull());
    expect(view.getByTestId("where").textContent).toBe("/editor");
  });

  it("lets same-page changes and clean forms through", () => {
    const dirty = mountRouted({ dirty: true });
    fireEvent.click(dirty.getByText("same page"));
    expect(dirty.getByTestId("where").textContent).toBe("/editor?tab=2");
    dirty.unmount();
    const clean = mountRouted({ dirty: false });
    fireEvent.click(clean.getByText("leave"));
    expect(clean.getByTestId("where").textContent).toBe("/elsewhere");
  });
});

describe("useUnsavedChangesGuard after a save", () => {
  // Regression (UX re-check N2): "Report incident" succeeded, navigated to the
  // new incident in its onSuccess while the form was still dirty, and the
  // guard held that navigation behind "Discard changes?".
  function mountSaving() {
    const Page = () => {
      const guard = useUnsavedChangesGuard({ dirty: true });
      const navigate = useNavigate();
      const location = useLocation();
      return (
        <>
          <span data-testid="where">{location.pathname}</span>
          <button
            type="button"
            onClick={() => {
              guard.markSaved();
              void navigate("/incidents/new-id");
            }}
          >
            saved
          </button>
          <button
            type="button"
            onClick={() => {
              guard.markSaved();
              void guard.confirmDiscard().then((ok) => {
                if (ok) void navigate("/closed");
              });
            }}
          >
            close
          </button>
        </>
      );
    };
    return render(
      <MemoryRouter initialEntries={["/incidents"]}>
        <ConfirmProvider>
          <Page />
        </ConfirmProvider>
      </MemoryRouter>,
    );
  }

  it("navigates to the saved object without asking", async () => {
    const view = mountSaving();
    fireEvent.click(view.getByText("saved"));
    await waitFor(() =>
      expect(view.getByTestId("where").textContent).toBe("/incidents/new-id"),
    );
    expect(view.queryByText("Discard changes?")).toBeNull();
  });

  it("closes without asking once saved", async () => {
    const view = mountSaving();
    fireEvent.click(view.getByText("close"));
    await waitFor(() =>
      expect(view.getByTestId("where").textContent).toBe("/closed"),
    );
    expect(view.queryByText("Discard changes?")).toBeNull();
  });
});
