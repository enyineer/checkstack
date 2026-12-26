import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent } from "@testing-library/react";
import {
  adminPersona,
  cleanup,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { LogstreamApi, type LogPattern } from "@checkstack/logstream-common";
import { PatternBuilderDialog } from "./PatternBuilderDialog";

afterEach(() => cleanup());

/** Type into a controlled field (Bun + React quirk: finish with a keyup). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const template = (): HTMLTextAreaElement => {
  const el = document.querySelector<HTMLTextAreaElement>("#pattern-raw-template");
  if (!el) throw new Error("missing the template field");
  return el;
};

async function renderBuilder(
  created: { template: string }[],
  maskLine?: (body: string) => Promise<string>,
) {
  return renderPlugin({
    // No `maskLine` and no seed: the builder opens in advanced mode.
    ui: (
      <PatternBuilderDialog
        streamId="stream-1"
        open
        onOpenChange={() => {}}
        maskLine={maskLine}
      />
    ),
    as: adminPersona(),
    apis: [
      mockApi(LogstreamApi, {
        testPattern: async () => ({ matchCount: 0, samples: [] }),
        createPattern: async (input: { streamId: string; template: string }) => {
          created.push(input);
          const pattern: LogPattern = {
            id: "pattern-1",
            streamId: input.streamId,
            template: input.template,
            tokenCount: 4,
            firstSeenAt: new Date(0),
            lastSeenAt: new Date(0),
            sampleBody: input.template,
            totalCount: 0,
            severityMax: 0,
            band: "info",
            origin: "user",
            hidden: false,
            mute: null,
          };
          return pattern;
        },
      }),
    ],
  });
}

describe("PatternBuilderDialog", () => {
  it("has one main button per step: Next, then Create pattern", async () => {
    const view = await renderBuilder([], async () => "user <*> logged in");
    expect(view.queryByRole("button", { name: "Create pattern" })).toBeNull();
    const line = document.querySelector<HTMLTextAreaElement>("#pattern-paste");
    if (!line) throw new Error("missing the log line field");
    typeInto(line, "user 42 logged in");
    fireEvent.click(view.getByRole("button", { name: "Next" }));
    expect(await view.findByRole("button", { name: "Create pattern" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "Next" })).toBeNull();
    expect(view.getByText(/Click the parts that change/)).toBeTruthy();
  });

  it("keeps Create pattern enabled and says what is missing", async () => {
    const created: { template: string }[] = [];
    const view = await renderBuilder(created);
    const create = view.getByRole("button", { name: "Create pattern" });
    expect(create.hasAttribute("disabled")).toBe(false);
    fireEvent.click(create);
    expect(await view.findByText("Enter a pattern first.")).toBeTruthy();

    typeInto(template(), "<*> <*>");
    fireEvent.click(create);
    expect(await view.findByText(/a pattern without one matches every line/)).toBeTruthy();
    expect(created).toEqual([]);
  });

  it("creates the pattern on Enter in the template field", async () => {
    const created: { template: string }[] = [];
    await renderBuilder(created);
    typeInto(template(), "user <*> logged in");
    fireEvent.keyDown(template(), { key: "Enter" });
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ template: "user <*> logged in" });
  });
});
