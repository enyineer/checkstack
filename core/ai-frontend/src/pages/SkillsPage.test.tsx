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
import { AiApi, aiAccess } from "@checkstack/ai-common";
import { SkillsPage } from "./SkillsPage";

afterEach(() => cleanup());

const MANAGER = userPersona({
  rules: [aiAccess.skillRead.qualifiedId, aiAccess.skillManage.qualifiedId],
});

/**
 * Type into a controlled input with plain DOM events (this package has no
 * direct testing-library dependency). Bun + React quirk: finish with a keyup.
 */
function typeInto(el: HTMLInputElement, value: string): void {
  act(() => {
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

const field = (id: string): HTMLInputElement => {
  const el = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
};

function click(el: HTMLElement): void {
  act(() => {
    el.click();
  });
}

/** Submit the form the way Enter in a field does. */
function submitFormOf(el: HTMLElement): void {
  const form = el.closest("form");
  if (!form) throw new Error("the field is not inside a form");
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

describe("SkillsPage skill dialog", () => {
  it("opens New skill in a dialog and explains what is missing inline", async () => {
    const view = await renderPlugin({
      ui: <SkillsPage />,
      as: MANAGER,
      apis: [mockApi(AiApi, { listSkills: async () => ({ skills: [] }) })],
    });
    click(await view.findByRole("button", { name: "New skill" }));
    expect(await view.findByRole("dialog")).toBeTruthy();
    expect(view.getByRole("heading", { name: "New skill" })).toBeTruthy();
    click(view.getByRole("button", { name: "Create skill" }));
    await waitFor(() => expect(view.getByText("Enter a name.")).toBeTruthy());
    expect(view.getByText("Describe what this skill is for.")).toBeTruthy();
    expect(view.calls.filter((call) => call.procedure === "createSkill")).toEqual([]);
  });

  it("shows a failed create inside the dialog and keeps it open", async () => {
    const view = await renderPlugin({
      ui: <SkillsPage />,
      as: MANAGER,
      apis: [
        mockApi(AiApi, {
          listSkills: async () => ({ skills: [] }),
          createSkill: async () => {
            throw new Error("A skill with this name already exists");
          },
        }),
      ],
    });
    click(await view.findByRole("button", { name: "New skill" }));
    await view.findByRole("dialog");
    typeInto(field("skill-name"), "Incident commander");
    typeInto(field("skill-description"), "Runs the incident");
    submitFormOf(field("skill-description"));
    await waitFor(() =>
      expect(view.getByText("A skill with this name already exists")).toBeTruthy(),
    );
    expect(view.getByRole("dialog")).toBeTruthy();
  });
});
