import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { DynamicForm } from "./DynamicForm";
import type { JsonSchema, OptionsResolver } from "./types";
import type { TemplateCompletionProvider } from "../TemplateValueInput";

afterEach(cleanup);

/** Projects per connection; "down" cannot be asked. */
const PROJECTS: Record<string, Array<{ value: string; label: string }>> = {
  a: [
    { value: "OPS", label: "Operations (A)" },
    { value: "WEB", label: "Web (A)" },
  ],
  b: [{ value: "WEB", label: "Web (B)" }],
  empty: [],
};

const projects: OptionsResolver = async ({ conn }) => {
  const list = PROJECTS[String(conn)];
  if (!list) throw new Error("down");
  return list;
};

const pick = { "x-options-resolver": "projects", "x-depends-on": ["conn"] };
const schema = (more: Record<string, unknown> = {}): JsonSchema => ({
  type: "object",
  required: ["project"],
  properties: {
    conn: { type: "string", "x-hidden": true },
    project: { type: "string", ...pick, ...more },
    second: { type: "string", ...pick, ...more },
  },
});

const noTemplates: TemplateCompletionProvider = () => ({ replaceStart: 0, replaceEnd: 0, items: [] });

function setup({
  initial,
  more,
  templates = false,
}: {
  initial: Record<string, unknown>;
  more?: Record<string, unknown>;
  templates?: boolean;
}) {
  const form = schema(more);
  const live: { value: Record<string, unknown>; valid?: boolean; set: (next: Record<string, unknown>) => void } = {
    value: initial,
    set: () => {},
  };
  function Harness(): React.ReactElement {
    const [value, setValue] = React.useState(initial);
    live.value = value;
    live.set = (next) => setValue((current) => ({ ...current, ...next }));
    return (
      <DynamicForm
        schema={form}
        value={value}
        onValueChange={setValue}
        onDefaultsFilled={() => {}}
        onValidChange={(valid) => (live.valid = valid)}
        optionsResolvers={{ projects }}
        {...(templates ? { templateCompletionProvider: noTemplates } : {})}
      />
    );
  }
  return { live, view: render(<Harness />) };
}

const settled = (view: ReturnType<typeof render>) =>
  waitFor(() => expect(view.queryAllByText("Loading options...")).toHaveLength(0));

describe("a list that depends on another field", () => {
  for (const [name, more] of [
    ["a plain list", {}],
    ["a searchable list", { "x-searchable": true }],
  ] as const) {
    it(`drops the values the new parent does not have (${name})`, async () => {
      const { live, view } = setup({ initial: { conn: "a", project: "OPS", second: "OPS" }, more });
      await settled(view);
      expect(live.valid).toBe(true);
      act(() => live.set({ conn: "b" }));
      await waitFor(() => expect([live.value.project, live.value.second]).toEqual([undefined, undefined]));
      expect(live.valid).toBe(false);
      expect(view.container.textContent).not.toContain("Operations");
    });
  }

  it("keeps a value the new parent also has, under its new name", async () => {
    const { live, view } = setup({ initial: { conn: "a", project: "WEB" }, more: { "x-searchable": true } });
    await view.findByText("Web (A)");
    act(() => live.set({ conn: "b" }));
    await view.findByText("Web (B)");
    expect(live.value.project).toBe("WEB");
  });

  it("clears for a parent without any options", async () => {
    const { live, view } = setup({ initial: { conn: "a", project: "OPS" } });
    await settled(view);
    act(() => live.set({ conn: "empty" }));
    await waitFor(() => expect(live.value.project).toBeUndefined());
  });

  it("keeps the value when the list cannot be loaded, and when the parent comes back", async () => {
    const { live, view } = setup({ initial: { conn: "a", project: "OPS" } });
    await settled(view);
    act(() => live.set({ conn: "down" }));
    await view.findAllByText(/Could not load the options/);
    expect(live.value.project).toBe("OPS");
    act(() => live.set({ conn: "a" }));
    await settled(view);
    expect(live.value.project).toBe("OPS");
  });

  it("keeps a value that arrived together with its parent, and says it is not listed", async () => {
    const { live, view } = setup({ initial: { conn: "a", project: "OPS" } });
    await settled(view);
    act(() => live.set({ conn: "b", project: "OLD" }));
    await view.findByText("The saved choice is not in the list");
    expect(live.value.project).toBe("OLD");
  });

  it("keeps a template and an id typed by hand, but not a choice from the old list", async () => {
    const { live, view } = setup({
      initial: { conn: "a", project: "{{ trigger.project }}", second: "OPS" },
      templates: true,
    });
    await settled(view);
    act(() => live.set({ conn: "b" }));
    await waitFor(() => expect(live.value.second).toBeUndefined());
    expect(live.value.project).toBe("{{ trigger.project }}");
  });
});
