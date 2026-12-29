import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { staticRead } from "@checkstack/frontend-api";
import {
  isDeepEqual,
  useEditorForm,
  type EditorLoaderOptions,
  type EditorLoaderResult,
} from "./useEditorForm";

interface Config {
  id: string;
  name: string;
  tags: string[];
}

interface Form {
  name: string;
  tags: string[];
}

const toForm = (config: Config): Form => ({
  name: config.name,
  tags: config.tags,
});

const loaded = (
  data: Config | undefined,
  dataUpdatedAt = 0,
): EditorLoaderResult<Config> => {
  if (data === undefined) return staticRead({ state: "loading" });
  const read = staticRead({ state: "ready", data });
  return read.state === "ready" ? { ...read, dataUpdatedAt } : read;
};

describe("isDeepEqual", () => {
  it("compares nested structures", () => {
    expect(isDeepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(isDeepEqual({ a: [1] }, { a: [1, 2] })).toBe(false);
    expect(isDeepEqual({ a: 1 }, { b: 1 })).toBe(false);
    expect(isDeepEqual([1], { 0: 1 })).toBe(false);
    expect(isDeepEqual(new Date(5), new Date(5))).toBe(true);
  });
});

describe("useEditorForm", () => {
  it("hands the loader gcTime: 0 so a reopened editor never reads a stale cache", () => {
    const seen: EditorLoaderOptions[] = [];
    renderHook(() =>
      useEditorForm({
        useLoader: (options) => {
          seen.push(options);
          return loaded(undefined);
        },
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    expect(seen[0]).toEqual({ gcTime: 0, keepOnError: true });
  });

  it("seeds once, tracks dirtiness and ignores a background refetch", () => {
    let current: Config | undefined = undefined;
    const { result, rerender } = renderHook(() =>
      useEditorForm({
        useLoader: () => loaded(current),
        key: (config) => config.id,
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    expect(result.current.isSeeded).toBe(false);
    expect(result.current.isLoading).toBe(true);

    current = { id: "1", name: "API", tags: ["a"] };
    rerender();
    expect(result.current.form).toEqual({ name: "API", tags: ["a"] });
    expect(result.current.isSeeded).toBe(true);
    expect(result.current.dirty).toBe(false);

    act(() => result.current.patch({ name: "API v2" }));
    expect(result.current.dirty).toBe(true);

    // A background refetch of the SAME record must not wipe the edit.
    current = { id: "1", name: "API (server)", tags: ["a"] };
    rerender();
    expect(result.current.form.name).toBe("API v2");

    // Another record re-seeds.
    current = { id: "2", name: "DB", tags: [] };
    rerender();
    expect(result.current.form).toEqual({ name: "DB", tags: [] });
    expect(result.current.dirty).toBe(false);
  });

  it("reset restores the loaded value", () => {
    const { result } = renderHook(() =>
      useEditorForm({
        data: { id: "1", name: "API", tags: [] },
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    act(() => result.current.patch({ name: "Changed" }));
    expect(result.current.dirty).toBe(true);
    act(() => result.current.reset());
    expect(result.current.form.name).toBe("API");
    expect(result.current.dirty).toBe(false);
  });

  it("submit re-baselines on success and keeps the edits on failure", async () => {
    const submitted: Form[] = [];
    const errors: unknown[] = [];
    const { result } = renderHook(() =>
      useEditorForm({
        data: { id: "1", name: "API", tags: [] },
        toForm,
        initial: { name: "", tags: [] },
        onSubmitError: (error) => errors.push(error),
      }),
    );
    act(() => result.current.patch({ name: "Saved" }));

    let ok = false;
    await act(async () => {
      ok = await result.current.submit(async (form) => {
        submitted.push(form);
      });
    });
    expect(ok).toBe(true);
    expect(submitted).toEqual([{ name: "Saved", tags: [] }]);
    expect(result.current.dirty).toBe(false);

    act(() => result.current.patch({ name: "Broken" }));
    await act(async () => {
      ok = await result.current.submit(async () => {
        throw new Error("nope");
      });
    });
    expect(ok).toBe(false);
    expect(errors).toHaveLength(1);
    expect(result.current.dirty).toBe(true);
    expect(result.current.form.name).toBe("Broken");
    expect(result.current.isSubmitting).toBe(false);
  });

  it("is a plain form for create mode (no loader, no data)", () => {
    const { result } = renderHook(() =>
      useEditorForm<Config, Form>({
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    expect(result.current.dirty).toBe(false);
    act(() => result.current.setForm({ name: "New", tags: [] }));
    expect(result.current.dirty).toBe(true);
  });
  it("markSaved re-baselines the current form", () => {
    const { result } = renderHook(() =>
      useEditorForm<Config, Form>({
        data: { id: "a", name: "A", tags: [] },
        key: (c) => c.id,
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    act(() => result.current.patch({ name: "B" }));
    expect(result.current.dirty).toBe(true);
    expect(result.current.baseline.name).toBe("A");
    act(() => result.current.markSaved());
    expect(result.current.dirty).toBe(false);
    expect(result.current.baseline.name).toBe("B");
  });

  it("markSaved with the sent value keeps later edits unsaved", () => {
    const { result } = renderHook(() =>
      useEditorForm<never, { name: string }>({ toForm: (data) => data, initial: { name: "" } }),
    );
    act(() => result.current.setForm({ name: "sent" }));
    const sent = result.current.form;
    act(() => result.current.setForm({ name: "later" }));
    act(() => result.current.markSaved(sent));
    expect(result.current.dirty).toBe(true);
    expect(result.current.baseline).toEqual({ name: "sent" });
  });

  it("re-seeds when the key meta (dataUpdatedAt) changes", () => {
    let updatedAt = 1;
    let name = "First";
    const { result, rerender } = renderHook(() =>
      useEditorForm<Config, Form>({
        useLoader: () => loaded({ id: "a", name, tags: [] }, updatedAt),
        key: (_c, { dataUpdatedAt }) => dataUpdatedAt,
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    expect(result.current.form.name).toBe("First");
    name = "Second";
    rerender();
    expect(result.current.form.name).toBe("First");
    updatedAt = 2;
    rerender();
    expect(result.current.form.name).toBe("Second");
  });

  it("never seeds the form from a failed read, and reports it", () => {
    const error = new Error("boom");
    const { result } = renderHook(() =>
      useEditorForm<Config, Form>({
        useLoader: () => staticRead({ state: "error", error }),
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    expect(result.current.isError).toBe(true);
    expect(result.current.error).toBe(error);
    expect(result.current.isSeeded).toBe(false);
    expect(result.current.isLoading).toBe(false);
  });

  it("treats a denied read as an error, never as an empty record", () => {
    const { result } = renderHook(() =>
      useEditorForm<Config, Form>({
        useLoader: () => staticRead({ state: "denied" }),
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    expect(result.current.isError).toBe(true);
    expect(result.current.isDenied).toBe(true);
    expect(result.current.isSeeded).toBe(false);
  });

  it("does not seed from placeholder data", () => {
    const { result } = renderHook(() =>
      useEditorForm<Config, Form>({
        useLoader: () => {
          const read = staticRead({ state: "ready", data: { id: "a", name: "Old", tags: [] } });
          return read.state === "ready" ? { ...read, isPlaceholderData: true } : read;
        },
        toForm,
        initial: { name: "", tags: [] },
      }),
    );
    expect(result.current.isSeeded).toBe(false);
  });
});
