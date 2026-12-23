import { describe, expect, it, mock, beforeEach } from "bun:test";
import {
  toastError,
  toastSuccess,
  withToast,
  type ToastApi,
} from "./toastTemplates";

const makeToastMock = (): ToastApi => ({
  show: mock(),
  success: mock(),
  error: mock(),
  warning: mock(),
  info: mock(),
});

describe("toastSuccess", () => {
  let toast: ToastApi;

  beforeEach(() => {
    toast = makeToastMock();
  });

  it("passes the action through to toast.success", () => {
    toastSuccess(toast, "Check created");

    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Check created");
  });
});

describe("toastError", () => {
  let toast: ToastApi;

  beforeEach(() => {
    toast = makeToastMock();
  });

  it("prefixes the action and includes the extracted error message", () => {
    toastError(toast, "Failed to create check", new Error("Backend unreachable"));

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "Failed to create check: Backend unreachable",
    );
  });

  it("uses the fallback message when error is not an Error or string", () => {
    toastError(toast, "Failed to delete check", null);

    expect(toast.error).toHaveBeenCalledWith(
      "Failed to delete check: Something went wrong. Try again in a moment.",
    );
  });

  it("accepts a string error and includes it verbatim", () => {
    toastError(toast, "Save failed", "validation: bad payload");

    expect(toast.error).toHaveBeenCalledWith(
      "Save failed: validation: bad payload",
    );
  });

  it("truncates the message to 100 characters with an ellipsis", () => {
    const longMessage = "x".repeat(200);
    toastError(toast, "Failed", new Error(longMessage));

    const mockedError = toast.error as ReturnType<typeof mock>;
    const call = mockedError.mock.calls[0];
    const arg = call[0];
    expect(typeof arg).toBe("string");
    if (typeof arg !== "string") throw new Error("expected string toast message");
    expect(arg.length).toBe(100);
    expect(arg.endsWith("…")).toBe(true);
  });

  it("leaves messages at or under 100 characters intact", () => {
    const shortMessage = "boom";
    toastError(toast, "Failed", new Error(shortMessage));

    expect(toast.error).toHaveBeenCalledWith("Failed: boom");
  });
});

describe("withToast", () => {
  it("resolves the value and shows the ok toast", async () => {
    const toast = makeToastMock();
    const result = await withToast(toast, Promise.resolve(7), { ok: "Saved", fail: "Failed" });
    expect(result).toEqual({ ok: true, value: 7 });
    expect(toast.success).toHaveBeenCalledWith("Saved");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows '{fail}: {message}' and resolves ok:false on rejection", async () => {
    const toast = makeToastMock();
    const error = new Error("boom");
    const result = await withToast(toast, Promise.reject(error), { fail: "Failed" });
    expect(result).toEqual({ ok: false, error });
    expect(toast.error).toHaveBeenCalledWith("Failed: boom");
  });

  it("stays silent on success without an ok message", async () => {
    const toast = makeToastMock();
    await withToast(toast, Promise.resolve(), { fail: "Failed" });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("skips the failure toast for a suppressed error but still reports it", async () => {
    const toast = makeToastMock();
    const error = new Error("inline");
    const result = await withToast(toast, Promise.reject(error), {
      fail: "Failed",
      suppress: (e) => e === error,
    });
    expect(result).toEqual({ ok: false, error });
    expect(toast.error).not.toHaveBeenCalled();
  });
});
