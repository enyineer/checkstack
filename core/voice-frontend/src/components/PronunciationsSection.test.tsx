import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import type { Pronunciation } from "@checkstack/voice-common";
import {
  PronunciationsView,
  type PronunciationsViewProps,
} from "./PronunciationsSection";

afterEach(cleanup);

/** Type into a field the way a person does: focus first, then change, then key up. */
function type(element: HTMLElement, value: string) {
  act(() => {
    element.focus();
    fireEvent.focusIn(element);
  });
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}

const grafana: Pronunciation = {
  id: "p1",
  word: "Grafana",
  kind: "respelling",
  value: "gra fah na",
  createdAt: "2026-12-18T00:00:00.000Z",
};

const view = (over: Partial<PronunciationsViewProps> = {}) => {
  const calls: unknown[] = [];
  const props: PronunciationsViewProps = {
    custom: [],
    builtIn: [{ word: "Kubernetes", kind: "ipa", value: "kˌubɚnˈɛtiz" }],
    canManage: true,
    busy: false,
    canHear: true,
    onAdd: async (input) => (calls.push({ add: input }), { ok: true }),
    onUpdate: async (args) => (calls.push({ update: args }), { ok: true }),
    onDelete: (args) => void calls.push({ delete: args }),
    onHear: async () => ({ ok: false, message: "no audio in tests" }),
    ...over,
  };
  return { calls, ...render(<PronunciationsView {...props} />) };
};

describe("PronunciationsView", () => {
  it("says there are none yet and lists the built-in words", () => {
    const { getByTestId } = view();
    expect(getByTestId("pronunciations-empty")).toBeTruthy();
    expect(getByTestId("pronunciations-builtin").textContent).toContain(
      "Kubernetes",
    );
  });

  it("adds a word with a respelling", async () => {
    const { calls, getByLabelText, getByRole } = view();
    type(getByLabelText("Word"), "Grafana");
    type(getByLabelText("How it sounds"), "gra fah na");
    fireEvent.click(getByRole("button", { name: "Create pronunciation" }));
    await waitFor(() =>
      expect(calls).toEqual([
        { add: { word: "Grafana", kind: "respelling", value: "gra fah na" } },
      ]),
    );
    await waitFor(() =>
      expect((getByLabelText("Word") as HTMLInputElement).value).toBe(""),
    );
  });

  it("rejects a word with spaces before asking the server, and shows a server refusal", async () => {
    const { calls, getByLabelText, getByRole, findByTestId } = view({
      onAdd: async () => ({
        ok: false,
        message: '"Grafana" already has a pronunciation.',
      }),
    });
    type(getByLabelText("Word"), "two words");
    type(getByLabelText("How it sounds"), "x");
    fireEvent.click(getByRole("button", { name: "Create pronunciation" }));
    expect((await findByTestId("pronunciation-error")).textContent).toMatch(
      /single word/,
    );
    type(getByLabelText("Word"), "Grafana");
    fireEvent.click(getByRole("button", { name: "Create pronunciation" }));
    await waitFor(() =>
      expect(getByRole("alert").textContent).toContain(
        "already has a pronunciation",
      ),
    );
    expect(calls).toEqual([]);
  });

  it("edits and deletes a word of your own", async () => {
    const { calls, getByLabelText, getByRole } = view({ custom: [grafana] });
    fireEvent.click(getByRole("button", { name: "Edit Grafana" }));
    expect((getByLabelText("Word") as HTMLInputElement).value).toBe("Grafana");
    type(getByLabelText("How it sounds"), "grah fah nah");
    fireEvent.click(getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(calls).toEqual([
        {
          update: {
            id: "p1",
            input: {
              word: "Grafana",
              kind: "respelling",
              value: "grah fah nah",
            },
          },
        },
      ]),
    );
    fireEvent.click(getByRole("button", { name: "Delete Grafana" }));
    expect(calls.at(-1)).toEqual({ delete: { id: "p1" } });
  });

  it("without the manage rule nothing can be added, changed or removed", () => {
    const { queryByRole, getByTestId } = view({
      custom: [grafana],
      canManage: false,
    });
    expect(queryByRole("button", { name: "Create pronunciation" })).toBeNull();
    expect(queryByRole("button", { name: "Edit Grafana" })).toBeNull();
    expect(queryByRole("button", { name: "Delete Grafana" })).toBeNull();
    expect(getByTestId("pronunciation-grafana")).toBeTruthy();
  });

  it("hearing a word is disabled until a voice is installed", () => {
    const { getByTestId } = view({ custom: [grafana], canHear: false });
    expect((getByTestId("hear-grafana") as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
