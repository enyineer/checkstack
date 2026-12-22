import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { copyText } from "./useCopyToClipboard";
import { CopyButton } from "../components/CopyButton";
import { ToastProvider } from "../components/ToastProvider";

afterEach(() => {
  cleanup();
  mock.restore();
});

describe("copyText", () => {
  it("writes to the clipboard and reports success", async () => {
    const writeText = mock(async (_text: string) => {});
    expect(await copyText({ text: "abc", clipboard: { writeText } })).toBe(true);
    expect(writeText).toHaveBeenCalledWith("abc");
  });
  it("reports failure when the write is refused or there is no clipboard", async () => {
    const refusing = { writeText: async () => Promise.reject(new Error("denied")) };
    expect(await copyText({ text: "abc", clipboard: refusing })).toBe(false);
    expect(await copyText({ text: "abc", clipboard: null })).toBe(false);
  });
});

describe("CopyButton", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis.navigator, "clipboard");
  const stub = (writeText: (text: string) => Promise<void>) =>
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  afterEach(() => {
    if (original) Object.defineProperty(globalThis.navigator, "clipboard", original);
  });

  it("copies the value, toasts with the label and shows a check", async () => {
    const writeText = mock(async (_text: string) => {});
    stub(writeText);
    const { getByRole, findByText } = render(
      <ToastProvider>
        <CopyButton value="https://x.test" label="Public link" />
      </ToastProvider>,
    );
    await act(async () => {
      fireEvent.click(getByRole("button", { name: "Copy Public link" }));
    });
    expect(writeText).toHaveBeenCalledWith("https://x.test");
    expect(await findByText("Public link copied")).toBeTruthy();
  });

  it("toasts a failure when the clipboard refuses", async () => {
    stub(async () => Promise.reject(new Error("denied")));
    const { getByRole, findByText } = render(
      <ToastProvider>
        <CopyButton value="v" text="Copy link" />
      </ToastProvider>,
    );
    await act(async () => {
      fireEvent.click(getByRole("button", { name: "Copy link" }));
    });
    expect(await findByText("Couldn't copy to clipboard")).toBeTruthy();
  });
});
