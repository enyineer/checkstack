import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { AiApi, aiAccess, type AiSkill } from "@checkstack/ai-common";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { SkillEditorPage } from "./SkillEditorPage";
import { SkillsPage } from "./SkillsPage";

afterEach(() => cleanup());

const MANAGER = userPersona({
  rules: [aiAccess.skillRead.qualifiedId, aiAccess.skillManage.qualifiedId],
});

/**
 * Type into a controlled input with plain DOM events (this package has no
 * direct testing-library dependency). Bun + React quirk: finish with a keyup.
 */
function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  act(() => {
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

const field = (id: string): HTMLInputElement | HTMLTextAreaElement => {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
};

function click(el: HTMLElement): void {
  act(() => {
    el.click();
  });
}

const LIST = "/automations/assistant/skills";
const Landing = () => <p data-testid="landed">{useLocation().pathname}</p>;
const at = (entry: string) => (
  <Routes>
    <Route path="/" element={<Navigate to={entry} replace />} />
    <Route path={`${LIST}/new`} element={<SkillEditorPage />} />
    <Route path={`${LIST}/:skillId/edit`} element={<SkillEditorPage />} />
    <Route path="*" element={<Landing />} />
  </Routes>
);

const skill: AiSkill = {
  id: "s1",
  name: "Commander",
  description: "Leads the incident",
  targets: ["chat"],
  systemPrompt: "Be calm",
  promptTemplate: "Summarize",
  source: "user",
};
const builtin: AiSkill = { ...skill, id: "ai.builtin", name: "Triage", source: "builtin" };

describe("SkillsPage", () => {
  it("links to the editor page and says where a skill is offered", async () => {
    const view = await renderPlugin({
      ui: <SkillsPage />,
      as: MANAGER,
      apis: [mockApi(AiApi, { listSkills: async () => ({ skills: [skill] }) })],
    });
    const link = await view.findByRole("link", { name: "New skill" });
    expect(link.getAttribute("href")).toBe(`${LIST}/new`);
    click(await view.findByRole("group", { name: "Open Commander" }));
    expect((await view.findByRole("link", { name: "Edit" })).getAttribute("href")).toBe(
      `${LIST}/s1/edit`,
    );
  });
});

describe("the skill editor", () => {
  it("names what is missing and does not save", async () => {
    const view = await renderPlugin({
      ui: at(`${LIST}/new`),
      as: MANAGER,
      apis: [mockApi(AiApi, {})],
    });
    expect(await view.findByRole("heading", { name: "New skill" })).toBeTruthy();
    expect(view.getByText(/The text this skill puts in the message box/)).toBeTruthy();
    click(view.getByRole("button", { name: "Create skill" }));
    await waitFor(() => expect(view.getAllByText("Enter a name.").length).toBeGreaterThan(0));
    expect(view.calls.filter((call) => call.procedure === "createSkill")).toEqual([]);
  });

  it("keeps the text and says why a save failed", async () => {
    const view = await renderPlugin({
      ui: at(`${LIST}/new`),
      as: MANAGER,
      apis: [
        mockApi(AiApi, {
          createSkill: async () => {
            throw new Error("A skill with this name already exists");
          },
        }),
      ],
    });
    await view.findByRole("heading", { name: "New skill" });
    typeInto(field("skill-name"), "Incident commander");
    typeInto(field("skill-description"), "Runs the incident");
    click(view.getByRole("button", { name: "Create skill" }));
    await waitFor(() =>
      expect(view.getByText(/A skill with this name already exists/)).toBeTruthy(),
    );
    expect(field("skill-name").value).toBe("Incident commander");
  });

  it("saves an emptied text as empty and goes back to the list", async () => {
    const view = await renderPlugin({
      ui: at(`${LIST}/s1/edit`),
      as: MANAGER,
      apis: [
        mockApi(AiApi, {
          listSkills: async () => ({ skills: [skill, builtin] }),
          updateSkill: async () => skill,
        }),
      ],
    });
    await waitFor(() => expect(field("skill-instructions").value).toBe("Be calm"));
    typeInto(field("skill-instructions"), "");
    click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(view.getByTestId("landed").textContent).toBe(LIST));
    expect(view.calls.find((call) => call.procedure === "updateSkill")?.input).toMatchObject({
      id: "s1",
      systemPrompt: "",
      promptTemplate: "Summarize",
    });
  });

  it("a built-in skill has no editor", async () => {
    const view = await renderPlugin({
      ui: at(`${LIST}/ai.builtin/edit`),
      as: MANAGER,
      apis: [mockApi(AiApi, { listSkills: async () => ({ skills: [builtin] }) })],
    });
    await waitFor(() => expect(view.getByText(/skill/i)).toBeTruthy());
    expect(document.querySelector("#skill-name")).toBeNull();
  });
});
