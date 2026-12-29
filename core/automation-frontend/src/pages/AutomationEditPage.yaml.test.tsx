import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { Navigate, Route, Routes } from "react-router";
import {
  adminPersona,
  cleanup,
  mockApi,
  renderPlugin,
  typeInto,
} from "@checkstack/test-utils-frontend";
import * as realUi from "@checkstack/ui";
import {
  AutomationApi,
  AutomationDefinitionSchema,
  type AutomationDefinition,
  type AutomationListItem,
} from "@checkstack/automation-common";

// Monaco does not run here: a plain text area stands in for it.
const realUiModule = { ...realUi };
mock.module("@checkstack/ui", () => ({
  ...realUiModule,
  CodeEditor: ({ value, onValueChange }: { value: string; onValueChange: (next: string) => void }) => (
    <textarea aria-label="YAML" value={value} onChange={(event) => onValueChange(event.target.value)} />
  ),
}));
afterAll(() => {
  mock.module("@checkstack/ui", () => realUiModule);
});

const { AutomationEditPage } = await import("./AutomationEditPage");

afterEach(() => cleanup());

const definition = (reason: string): AutomationDefinition => ({
  name: "Page the team",
  triggers: [{ id: "opened", event: "incident.created" }],
  conditions: [],
  actions: [{ id: "end", stop: { reason } }],
  mode: "single",
  concurrency_scope: "automation",
  max_runs: 10,
});

interface Save {
  name?: string;
  description?: string | null;
  definition?: unknown;
}

/** The page over a server that stores what it is sent. */
async function renderEditor({
  reason = "first",
  answer = async () => {},
}: { reason?: string; answer?: () => Promise<void> } = {}) {
  let stored: AutomationListItem = {
    id: "a1",
    name: "Page the team",
    description: "Old text",
    status: "enabled",
    runAs: "app-1",
    definition: definition(reason),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
  const saves: Save[] = [];
  const view = await renderPlugin({
    ui: (
      <Routes>
        <Route path="/" element={<Navigate to="/automations/a1" replace />} />
        <Route path="/automations/:automationId" element={<AutomationEditPage />} />
      </Routes>
    ),
    as: adminPersona(),
    apis: [
      mockApi(AutomationApi, {
        getAutomation: async () => stored,
        validateDefinition: async () => ({ valid: true, errors: [], warnings: [] }) as never,
        updateAutomation: async (input) => {
          saves.push(input);
          await answer();
          stored = { ...stored, definition: AutomationDefinitionSchema.parse(input.definition) };
          return stored;
        },
        listTriggers: async () => ({ items: [], total: 0 }) as never,
        listActions: async () => ({ items: [], total: 0 }) as never,
      }),
    ],
  });
  const openYaml = async () => {
    fireEvent.click(await view.findByRole("tab", { name: "YAML" }));
    return (await view.findByRole("textbox", { name: "YAML" })) as HTMLTextAreaElement;
  };
  const save = () => fireEvent.click(view.getByRole("button", { name: "Save changes" }));
  return { view, saves, openYaml, save };
}

const savedWithReason = (reason: string) =>
  expect.objectContaining({ actions: [expect.objectContaining({ stop: { reason } })] });

describe("AutomationEditPage: the YAML mode", () => {
  it("saves a template whose placeholder was replaced in the YAML", async () => {
    const { saves, openYaml, save } = await renderEditor({ reason: "REPLACE_ME" });
    const yaml = await openYaml();
    typeInto({ element: yaml, value: yaml.value.replace("REPLACE_ME", "done") });
    save();
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]?.definition).toEqual(savedWithReason("done"));
    expect(yaml.value).toContain("done");
  });

  it("keeps the written YAML when a placeholder blocks the save", async () => {
    const { view, saves, openYaml, save } = await renderEditor();
    const yaml = await openYaml();
    typeInto({ element: yaml, value: yaml.value.replace("first", "REPLACE_ME") });
    save();
    await waitFor(() =>
      expect(view.getByRole("tab", { name: "Visual" }).getAttribute("aria-selected")).toBe("true"),
    );
    expect((await openYaml()).value).toContain("REPLACE_ME");
    expect(saves).toHaveLength(0);
  });

  it("goes back to the last SAVED text on discard", async () => {
    const { view, saves, openYaml, save } = await renderEditor();
    const yaml = await openYaml();
    typeInto({ element: yaml, value: yaml.value.replace("first", "second") });
    save();
    await waitFor(() => expect(saves).toHaveLength(1));
    await view.findByRole("button", { name: "No changes" });
    typeInto({ element: yaml, value: yaml.value.replace("second", "third") });
    fireEvent.click(await view.findByRole("button", { name: /Discard/ }));
    expect(yaml.value).toContain("second");
    await view.findByRole("button", { name: "No changes" });
  });

  it("writes a changed run setting into the YAML and saves it", async () => {
    const { view, saves, openYaml, save } = await renderEditor();
    const yaml = await openYaml();
    typeInto({ element: yaml, value: `# why\n${yaml.value.replace("mode: single", "mode: parallel")}` });
    fireEvent.click(view.getByRole("button", { name: /^Advanced/ }));
    typeInto({ element: view.getByLabelText(/Most runs at the same time/), value: "7" });
    expect(yaml.value).toContain("max_runs: 7");
    expect(yaml.value).toContain("# why");
    save();
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]?.definition).toMatchObject({ mode: "parallel", max_runs: 7 });
  });
});

describe("AutomationEditPage: saving", () => {
  it("keeps what was edited during a save unsaved", async () => {
    let finish = () => {};
    const { view, saves, save } = await renderEditor({
      answer: () => new Promise<void>((resolve) => (finish = resolve)),
    });
    const name = (await view.findByLabelText(/^Name/)) as HTMLInputElement;
    typeInto({ element: name, value: "Sent" });
    save();
    await waitFor(() => expect(saves).toHaveLength(1));
    typeInto({ element: name, value: "Later" });
    finish();
    await view.findByRole("button", { name: "Save changes" });
    expect(name.value).toBe("Later");
    expect(saves[0]?.name).toBe("Sent");
  });

  it("clears the description", async () => {
    const { view, saves, save } = await renderEditor();
    typeInto({ element: await view.findByLabelText(/^Description/), value: "" });
    save();
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]?.description).toBeNull();
  });
});
