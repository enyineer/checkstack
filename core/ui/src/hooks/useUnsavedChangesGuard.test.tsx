import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { act, fireEvent, render } from "@testing-library/react";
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
    fireEvent.click(view.getByRole("button", { name: "Discard" }));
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
